#!/usr/bin/env python3
"""
Decide whether it's time to refresh the data: the GitHub workflow runs this every 30 minutes overnight.

It's time when the most recent NHL game day (US Eastern date) has finished, i.e.
  * every game that day is final, and
  * at least HOURS_AFTER_LAST_START hours have passed since the day's last game started
    (default 3: a game takes about 2.5 hours, plus a little time for the NHL to post recaps), and
  * that game day hasn't been processed yet (site/data/nhl_meta.json -> last_game_day).

When there's no full update to do, it also decides whether to refresh just the upcoming games (`refresh=true`):
  * twice a day, in the morning and afternoon (US Eastern), so start times, TV and win chances are current, and
  * whenever the published list is behind the NHL schedule (e.g. it still shows a game day that has finished).

Prints `update=true|false`, `refresh=true|false` and `game_day=YYYY-MM-DD` lines; in GitHub Actions they're also written to $GITHUB_OUTPUT.

With --wait (used by scheduled runs): if the newest game day has started but isn't ready yet, keep checking every
10 minutes until it is, for at most WAIT_HOURS hours (default 5). If it's still not ready then, it prints
still_waiting=true and the workflow starts a fresh run to carry on. GitHub's scheduler drops most runs, so one run
that fires mid-evening has to be enough to catch the night's games.
"""
import csv
import datetime as dt
import json
import os
import sys
import time
import urllib.request
from zoneinfo import ZoneInfo

HOURS = float(os.environ.get("HOURS_AFTER_LAST_START", "3"))
WAIT_HOURS = float(os.environ.get("WAIT_HOURS", "5"))
POLL_SECONDS = 600
# Refresh the upcoming games between ET hours REFRESH_FROM and REFRESH_UNTIL whenever the list is older than
# REFRESH_EVERY hours: with hourly checks that's once in the morning and once in the afternoon.
REFRESH_FROM, REFRESH_UNTIL, REFRESH_EVERY = 9, 19, 6
FORCE = os.environ.get("FORCE", "").lower() in ("1", "true", "yes")
DATA = os.path.join(os.path.dirname(os.path.abspath(__file__)), "site", "data")
META = os.path.join(DATA, "nhl_meta.json")
UPCOMING = os.path.join(DATA, "nhl_upcoming.csv")
ET = ZoneInfo("America/New_York")


def get(url):
    req = urllib.request.Request(url, headers={"User-Agent": "nhl-ratings/1.0"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.load(r)


def games_on(day):
    week = get(f"https://api-web.nhle.com/v1/schedule/{day}")
    for d in week.get("gameWeek", []):
        if d["date"] == day:
            return [g for g in d["games"] if g.get("gameType") in (2, 3)]
    return []


def decide(now_utc):
    """(update, game_day, reason, ready_at) — ready_at is set only when waiting longer could turn this into an update."""
    last_done = ""
    if os.path.exists(META):
        last_done = json.load(open(META)).get("last_game_day", "")
    today_et = now_utc.astimezone(ET).date()
    # The newest game day that could be over: today's (late at night) or yesterday's (after midnight ET).
    for day in (today_et, today_et - dt.timedelta(days=1)):
        day = day.isoformat()
        games = games_on(day)
        if not games:
            continue
        starts = [dt.datetime.fromisoformat(g["startTimeUTC"].replace("Z", "+00:00")) for g in games]
        if starts and now_utc < min(starts):
            continue                                    # this day hasn't started yet: look at the day before
        played = [g for g in games if g.get("gameScheduleState", "OK") == "OK"]   # skip postponed / cancelled
        final = all(g.get("gameState") in ("OFF", "FINAL") for g in played)
        ready_at = max(starts) + dt.timedelta(hours=HOURS)
        if FORCE:
            return True, day, "forced", None
        if day <= last_done:
            return False, day, f"{day} already processed", None
        if not final:
            return False, day, f"{day}: games still in progress", ready_at
        if now_utc < ready_at:
            return False, day, f"{day}: waiting until {ready_at:%H:%M} UTC ({HOURS:g} h after the last start)", ready_at
        return True, day, f"{day}: all {len(games)} games final", None
    return FORCE, "", "no games in the last two days" + (" (forced)" if FORCE else ""), None


def refresh_due(now_utc):
    """(refresh, reason): should the upcoming games list be rebuilt from the NHL schedule?"""
    meta = json.load(open(META)) if os.path.exists(META) else {}
    gtype = 3 if meta.get("playoffs") else 2
    listed = set()
    if os.path.exists(UPCOMING):
        with open(UPCOMING, newline="") as f:
            listed = {r["date"] for r in csv.DictReader(f)}
    # The day the list should show: the first day from today (ET) with a game still to finish, as nhl_ratings.py picks it.
    today = now_utc.astimezone(ET).date().isoformat()
    want = ""
    for d in get(f"https://api-web.nhle.com/v1/schedule/{today}").get("gameWeek", []):
        if any(g.get("gameType") == gtype and g.get("gameState") not in ("OFF", "FINAL")
               and g.get("gameScheduleState", "OK") == "OK" for g in d["games"]):
            want = d["date"]
            break
    if listed != ({want} if want else set()):
        return True, f"upcoming list shows {', '.join(sorted(listed)) or 'nothing'}, the schedule says {want or 'nothing'}"
    written = meta.get("upcoming_at") or meta.get("generated_at")
    age = (now_utc - dt.datetime.fromisoformat(written.replace("Z", "+00:00"))).total_seconds() / 3600 if written else 99
    hour = now_utc.astimezone(ET).hour
    if want and REFRESH_FROM <= hour < REFRESH_UNTIL and age >= REFRESH_EVERY:
        return True, f"upcoming list is {age:.0f} h old: twice-daily refresh"
    return False, f"upcoming list is current ({want or 'no games ahead'}, {age:.0f} h old)"


def now():
    return dt.datetime.now(dt.timezone.utc)


def decide_waiting(wait):
    deadline = now() + dt.timedelta(hours=WAIT_HOURS)
    while True:
        try:
            update, day, why, ready_at = decide(now())
        except OSError as e:                      # a flaky NHL API call shouldn't end a long wait
            if not wait or now() >= deadline:
                raise
            print(f"NHL API error ({e}); retrying", file=sys.stderr, flush=True)
            time.sleep(60)
            continue
        if update or not wait or ready_at is None:
            return update, day, why, False
        if now() >= deadline:
            return update, day, why + f" — stopped waiting after {WAIT_HOURS:g} h", True
        # sleep until the ready time if that's sooner, else poll
        pause = POLL_SECONDS if now() >= ready_at else min(POLL_SECONDS, (ready_at - now()).total_seconds() + 5)
        pause = max(30.0, min(pause, (deadline - now()).total_seconds()))
        print(f"{why}; checking again in {pause / 60:.0f} min", file=sys.stderr, flush=True)
        time.sleep(pause)


if __name__ == "__main__":
    update, day, why, still_waiting = decide_waiting("--wait" in sys.argv[1:])
    print(why, file=sys.stderr)
    refresh = False
    if not update and "--wait" not in sys.argv[1:]:
        refresh, why_r = refresh_due(now())
        print(why_r, file=sys.stderr)
    lines = [f"update={'true' if update else 'false'}", f"refresh={'true' if refresh else 'false'}", f"game_day={day}",
             f"still_waiting={'true' if still_waiting else 'false'}"]
    print("\n".join(lines))
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a") as f:
            f.write("\n".join(lines) + "\n")

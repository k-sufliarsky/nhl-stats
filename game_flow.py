"""
Game flow: every shot with its location and result, the power-play and empty-net stretches, and the chance of
winning through the game. nhl_ratings.py writes one file per team, site/data/shots/<TEAM>.json, with all of the
team's games this season (both teams' shots, so a game needs only one file).

The in-game win chance is a logistic model fitted by build_model.py on earlier seasons (model.json -> "winprob"):

    logit P(home wins) = b0 + b1 * lead / sqrt(r + c) + b2 * (skater edge) / sqrt(r + c) / 10 + b3 * r
                         + (a0 + a1 * r) * logit(pre-game chance)

r is the share of regulation left (1 at puck drop, 0 from the end of the third period on), lead is home goals
minus away goals, and the skater edge includes the extra attacker when a goalie is pulled. A lead is worth more the less
time is left; the pre-game edge fades as the game goes on but never quite goes away (it still matters in overtime).
"""
import math
from collections import defaultdict

import numpy as np

REG = 3600            # seconds of regulation
STEP = 30             # win chance is stored every 30 seconds of game time
SHOT_KINDS = {"shot-on-goal": "S", "goal": "G", "missed-shot": "M", "blocked-shot": "B"}
MISS = {"wide-left": "wl", "wide-right": "wr", "above-crossbar": "hi", "high-and-wide-left": "hl",
        "high-and-wide-right": "hr", "hit-left-post": "pl", "hit-right-post": "pr", "hit-crossbar": "cb",
        "short": "sh", "failed-bank-attempt": "fb"}
SHOT_TYPES = {"wrist": "wr", "snap": "sn", "slap": "sl", "backhand": "bk", "tip-in": "tp", "deflected": "df",
              "wrap-around": "wa", "poke": "pk", "bat": "bt", "between-legs": "bl", "cradle": "cr"}


def _secs(mmss):
    m, s = mmss.split(":")
    return int(m) * 60 + int(s)


def logit(p):
    p = min(max(p, 1e-4), 1 - 1e-4)
    return math.log(p / (1 - p))


def _sit(code):
    """situationCode 'AGASHSHG' style (away goalie, away skaters, home skaters, home goalie) -> (home, away) players
    and whether each net is empty. The skater counts already include the extra attacker when a goalie is pulled."""
    if not code or len(code) != 4 or not code.isdigit():
        return 5, 5, False, False
    ag, a_s, h_s, hg = map(int, code)
    return h_s, a_s, hg == 0, ag == 0


def timeline(pbp):
    """Game state after every play: [(t, home lead, home skaters, away skaters, home net empty, away net empty)],
    t in seconds from puck drop (shootouts left out), plus the time the game ended."""
    hid = pbp["homeTeam"]["id"]
    out, lead, end = [(0, 0, 5, 5, False, False)], 0, 0
    for p in pbp.get("plays", []):
        pd_ = p["periodDescriptor"]
        if pd_.get("periodType") == "SO":
            break
        t = (pd_["number"] - 1) * 1200 + _secs(p["timeInPeriod"])
        end = max(end, t)
        if p["typeDescKey"] == "goal":
            lead += 1 if (p.get("details") or {}).get("eventOwnerTeamId") == hid else -1
        hs, as_, hen, aen = _sit(p.get("situationCode"))
        out.append((t, lead, hs, as_, hen, aen))
    return out, end


def _features(t, lead, hs, as_, c):
    r = max(0.0, REG - t) / REG
    k = 1 / math.sqrt(r + c)
    return r, [1.0, lead * k, (hs - as_) * k * 0.1, r]


def win_chance(t, lead, hs, as_, p_home, wp):
    r, f = _features(t, lead, hs, as_, wp["c"])
    a0, a1 = wp["pre"]
    z = float(np.dot(wp["coef"], f)) + (a0 + a1 * r) * logit(p_home)
    return 1 / (1 + math.exp(-z))


def sample(states, end, step=STEP):
    """The state at every `step` seconds from 0 to the end of the game."""
    out, i, cur = [], 0, states[0]
    for t in range(0, end + 1, step):
        while i < len(states) and states[i][0] <= t:
            cur = states[i]; i += 1
        out.append((t,) + tuple(cur[1:4]))
    return out


def win_series(pbp, p_home, wp, home_won):
    """Home win chance (per mille) every STEP seconds, ending at 0 or 1000 when the game is decided."""
    states, end = timeline(pbp)
    vals = [round(1000 * win_chance(t, lead, hs, as_, p_home, wp)) for t, lead, hs, as_ in sample(states, end)]
    vals.append(1000 if home_won else 0)
    return vals


def fit_winprob(games, cs=(0.015, 0.03, 0.05, 0.08)):
    """games: [(pbp, home pre-game chance, home won)] -> the model dict, fitted by Newton's method for each c."""
    best = None
    for c in cs:
        X, y = [], []
        for pbp, p0, hw in games:
            states, end = timeline(pbp)
            l0 = logit(p0)
            for t, lead, hs, as_ in sample(states, min(end, REG + 300), 60):
                r, f = _features(t, lead, hs, as_, c)
                X.append(f + [l0, l0 * r]); y.append(float(hw))
        X, y = np.array(X), np.array(y)
        w = np.zeros(X.shape[1])
        for _ in range(30):
            p = 1 / (1 + np.exp(-X @ w))
            w += np.linalg.solve(X.T @ (X * (p * (1 - p))[:, None]) + 1e-6 * np.eye(len(w)), X.T @ (y - p))
        p = np.clip(1 / (1 + np.exp(-X @ w)), 1e-9, 1 - 1e-9)
        ll = float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p)))
        if best is None or ll < best[0]:
            best = (ll, c, w, X, y, p)
    ll, c, w, X, y, p = best
    late = (X[:, 3] < 300 / REG) & (X[:, 3] > 0) & (X[:, 1] != 0)      # the last 5 minutes of regulation, someone leading
    lp, ly = p[late], y[late]
    return dict(coef=[round(float(v), 5) for v in w[:4]], pre=[round(float(v), 5) for v in w[4:]], c=c,
                states=len(y), log_loss=round(ll, 4),
                late_lead=dict(states=int(late.sum()), predicted=round(float(np.mean(np.maximum(lp, 1 - lp))), 4),
                               leader_won=round(float(np.mean((lp > 0.5) == (ly == 1))), 4)))


def check_winprob(games, wp):
    """Log loss and calibration on games the model never saw."""
    ps, ys = [], []
    for pbp, p0, hw in games:
        states, end = timeline(pbp)
        for t, lead, hs, as_ in sample(states, min(end, REG + 300), 60):
            ps.append(win_chance(t, lead, hs, as_, p0, wp)); ys.append(float(hw))
    p, y = np.clip(ps, 1e-9, 1 - 1e-9), np.array(ys)
    bins = []
    for lo in np.arange(0, 1, 0.1):
        m = (p >= lo) & (p < lo + 0.1)
        if m.sum() > 50:
            bins.append([round(float(lo), 1), round(float(p[m].mean()), 3), round(float(y[m].mean()), 3), int(m.sum())])
    return dict(states=len(y), log_loss=round(float(-np.mean(y * np.log(p) + (1 - y) * np.log(1 - p))), 4), calibration=bins)


def strength_spans(pbp, end):
    """Stretches of power play or empty net, from each play's situation: [[start, end, kind]] where kind is
    'PPh'/'PPa' (home/away has more skaters) or 'ENh'/'ENa' (home/away net empty). A stretch starts at the play
    that first shows it (or the penalty that caused it) and ends at the first play without it, or earlier when
    the penalty runs out between plays."""
    plays = []
    expiry = []          # penalty end times, to close a power play that ends between plays
    for p in pbp.get("plays", []):
        pd_ = p["periodDescriptor"]
        if pd_.get("periodType") == "SO":
            break
        t = (pd_["number"] - 1) * 1200 + _secs(p["timeInPeriod"])
        if p["typeDescKey"] == "penalty":
            dur = (p.get("details") or {}).get("duration") or 0
            if dur in (2, 4, 5):
                expiry.append(t + dur * 60)
        plays.append((t, p.get("situationCode"), p["typeDescKey"]))
    spans, open_ = [], {}
    def kinds(code):
        hs, as_, hen, aen = _sit(code)
        out = set()
        if hen: out.add("ENh")
        if aen: out.add("ENa")
        hsk, ask = hs - (1 if hen else 0), as_ - (1 if aen else 0)   # skaters only, for the power play
        if hsk > ask: out.add("PPh")
        elif ask > hsk: out.add("PPa")
        return out
    prev_t = 0
    for t, code, kind in plays:
        if kind in ("period-start", "period-end", "game-end", "stoppage", "shootout-complete"):
            prev_t = t
            continue
        now = kinds(code)
        for k in list(open_):
            if k not in now:
                stop = t
                if k.startswith("PP"):
                    gone = [e for e in expiry if open_[k] < e <= t]
                    if gone:
                        stop = min(gone)
                spans.append([open_[k], stop, k]); del open_[k]
        for k in now:
            if k not in open_:
                open_[k] = prev_t if k.startswith("EN") else t
        prev_t = t
    for k, s in open_.items():
        spans.append([s, end, k])
    # a period break ends nothing, but drop slivers under 5 seconds
    return sorted([s for s in spans if s[1] - s[0] >= 5], key=lambda s: s[0])


def shot_rows(pbp, home_id, xg_by_event):
    """One compact row per shot attempt, both teams:
    [period, second of period, home?1:0, shooter, x, y, result, miss reason, shot type, xG*1000 (-1: blocked), strength, flags]
    Coordinates are turned so every team shoots at the net on the right (x toward +89).
    result: G goal, S saved, M missed, B blocked. strength: EV, PP, SH, EN (shooting at an empty net) or
    EA (even skaters, with the shooting team's goalie pulled for an extra attacker).
    flags: 1 rebound, 2 rush (from the xG model's shot data)."""
    out = []
    team_of = {r["playerId"]: r["teamId"] for r in pbp.get("rosterSpots", [])}
    for p in pbp.get("plays", []):
        kind = p["typeDescKey"]
        if kind not in SHOT_KINDS:
            continue
        pd_ = p["periodDescriptor"]
        if pd_.get("periodType") == "SO":
            continue
        d = p.get("details") or {}
        x, y = d.get("xCoord"), d.get("yCoord")
        side = p.get("homeTeamDefendingSide")
        shooter = d.get("scoringPlayerId") or d.get("shootingPlayerId") or 0
        team = team_of.get(shooter, d.get("eventOwnerTeamId"))     # blocked shots too: the event is the shooting team's
        is_home = team == home_id
        if x is None or y is None or side not in ("left", "right"):
            continue
        # the home team shoots at the net on the side it doesn't defend
        attacks_right = (side == "left") if is_home else (side == "right")
        if not attacks_right:
            x, y = -x, -y
        hs, as_, hen, aen = _sit(p.get("situationCode"))
        mine, theirs = (hs, as_) if is_home else (as_, hs)
        my_en, their_en = (hen, aen) if is_home else (aen, hen)
        mine -= 1 if my_en else 0
        theirs -= 1 if their_en else 0
        strength = ("EN" if their_en else "PP" if mine > theirs else "SH" if mine < theirs else "EA" if my_en else "EV")
        sx = xg_by_event.get(p.get("eventId"))
        xg = round(1000 * sx[0]) if sx else -1
        flags = (1 if sx and sx[1] else 0) | (2 if sx and sx[2] else 0)
        out.append([pd_["number"], _secs(p["timeInPeriod"]), int(is_home), shooter, int(x), int(y),
                    "G" if kind == "goal" else SHOT_KINDS[kind], MISS.get(d.get("reason"), "") if kind == "missed-shot" else "",
                    SHOT_TYPES.get(d.get("shotType") or "", ""), xg, strength, flags])
    return out


def team_files(ids, boxes, pbps, parsed, p_home, wp):
    """{team abbrev: file contents} for every team that played in `ids`."""
    by_team = defaultdict(list)
    for gid in ids:
        box, pbp, P = boxes[gid], pbps[gid], parsed[gid]
        h, a = box["homeTeam"], box["awayTeam"]
        xg_by_event = {s["eid"]: (s.get("xg", 0.0), s["rebound"], s["rush"]) for s in P["shots"] if s.get("eid") is not None}
        states, end = timeline(pbp)
        last = (box.get("gameOutcome") or {}).get("lastPeriodType", "REG")
        g = dict(id=gid, date=box["gameDate"], home=h["abbrev"], away=a["abbrev"], hs=h["score"], as_=a["score"],
                 end=last, len=end, pre=round(1000 * p_home[gid]),
                 wp=win_series(pbp, p_home[gid], wp, h["score"] > a["score"]) if wp else None,
                 spans=strength_spans(pbp, end), shots=shot_rows(pbp, h["id"], xg_by_event))
        g["as"] = g.pop("as_")
        by_team[h["abbrev"]].append(g)
        by_team[a["abbrev"]].append(g)
    return {t: dict(team=t, step=STEP, cols=["per", "t", "home", "shooter", "x", "y", "res", "miss", "type", "xg", "str", "flags"],
                    games=sorted(gs, key=lambda g: (g["date"], g["id"])))
            for t, gs in by_team.items()}

(function () {
  const fmt1 = d3.format('.1f');
  const fmt2 = d3.format('.2f');
  const fmt0 = d3.format('.0f');
  // Every score and rating on the site runs 0-100, with 50 = average.
  const rchip = (v) => chip(v);
  const dateFmt = d3.utcFormat('%b %-d');
  const longDate = d3.utcFormat('%B %-d, %Y');
  const parseDate = d3.utcParse('%Y-%m-%d');
  const safeUrl = (u) => (/^https:\/\/((www\.)?nhl\.com\/|players\.brightcove\.net\/6415718365001\/|www\.youtube\.com\/(watch\?v=|results\?search_query=))/.test(u || '') ? u : null);

  const hrColor = (v) => {
    if (v == null || isNaN(v)) return 'transparent';
    const pct = Math.round(8 + Math.min(1, Math.abs(v - 50) / 45) * 52);
    return 'color-mix(in oklab, var(' + (v >= 50 ? '--color-ok' : '--color-bad') + ') ' + pct + '%, var(--color-panel))';
  };
  const team = () => dash.params().team || '';
  const group = () => dash.params().group || '';          // a conference or division name, when no single team is picked
  // Is this team in what the reader picked: the team itself, its conference or division, or (nothing picked) the league?
  let scopeIndex = null;
  function inScope(code) {
    if (team()) return code === team();
    const g = group();
    if (!g) return true;
    const st = dash.data('standings');
    if (st.status !== 'ok' || !st.data) return true;
    if (!scopeIndex || scopeIndex.data !== st.data) scopeIndex = { data: st.data, map: new Map(st.data.map((r) => [r.team, r])) };
    const r = scopeIndex.map.get(code);
    return !!r && (r.division === g || r.conference === g);
  }
  function scopeName() {
    const g = group();
    if (!g) return 'the whole league';
    return g + (g === 'Eastern' || g === 'Western' ? ' Conference' : ' Division');
  }
  // Sections that need a team: hidden until one is picked, with a hint in their place.
  const TEAM_SECTIONS = ['team', 'team-trend', 'grid', 'game'];   // the rest switch to league-wide views
  function syncTeamSections() {
    const has = !!team();
    const setHidden = (el, want) => { if (el && el.hidden !== want) el.hidden = want; };   // only touch it when it changes
    TEAM_SECTIONS.forEach((id) => setHidden(document.getElementById(id), !has));
    setHidden(document.getElementById('hr-no-team'), has);
    document.querySelectorAll('.view-tabs [data-needs-team]').forEach((a) => setHidden(a, !has));
    setHidden(document.getElementById('groups'), has);
    if (!has && curView === 'team') showView('players');
    document.querySelectorAll('.hr-season').forEach((t) => t.classList.toggle('one-team', has));   // team column only in the league view
  }
  // The stats page shows one view at a time: Players, Team (once a team is picked), Lines, Divisions & standings.
  let curView = 'players';
  function showView(v) {
    if (v === 'team' && !team()) v = 'players';
    curView = v;
    document.querySelectorAll('#stats .view').forEach((d) => { const want = d.dataset.view !== v; if (d.hidden !== want) d.hidden = want; });
    document.querySelectorAll('.view-tabs [data-view]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.view === v)));
  }
  document.querySelectorAll('.view-tabs [data-view]').forEach((b) => b.addEventListener('click', () => {
    showView(b.dataset.view);
    const tabs = document.querySelector('.view-tabs');
    if (tabs && tabs.getBoundingClientRect().top < 0) tabs.scrollIntoView({ block: 'start' });
  }));
  // Keep the sticky section links just below the sticky team strip, whatever height it wraps to.
  try {
    const head = document.querySelector('.app-head'), strip = document.getElementById('teams');
    const setVars = () => {
      document.documentElement.style.setProperty('--head-h', (head ? head.offsetHeight : 58) + 'px');
      document.documentElement.style.setProperty('--scope-h', (strip && getComputedStyle(strip).position === 'sticky' ? strip.offsetHeight : 0) + 'px');
    };
    new ResizeObserver(setVars).observe(document.body);
    if (strip) new ResizeObserver(setVars).observe(strip);
  } catch (e) { /* older browsers: the links just sit a little lower */ }
  // One shared tooltip on top of the page. Fixed to the window so scrolling tables and chart edges can't cut it off;
  // it opens below the point, or above it when there isn't room below.
  let floatTip = null;
  function tooltip() {
    if (!floatTip) {
      floatTip = document.createElement('div');
      floatTip.className = 'hr-tip hr-tip-float';
      floatTip.setAttribute('role', 'tooltip');
      floatTip.hidden = true;
      document.body.appendChild(floatTip);
      const hide = () => { floatTip.hidden = true; };
      window.addEventListener('scroll', hide, { passive: true });
      document.addEventListener('scroll', hide, { passive: true, capture: true });
    }
    return floatTip;
  }
  function showTooltip(anchor, lines) {
    const tip = tooltip();
    tip.replaceChildren();
    lines.forEach((t, i) => {
      if (i === 0) { const h = document.createElement('strong'); h.textContent = t; tip.appendChild(h); return; }
      const s = document.createElement('span'); s.textContent = t; tip.append(s, document.createElement('br'));
    });
    tip.hidden = false;
    const tw = tip.offsetWidth, th = tip.offsetHeight;
    let x = anchor.left + anchor.width / 2 - tw / 2;
    x = Math.max(8, Math.min(x, window.innerWidth - tw - 8));
    let y = anchor.bottom + 8;
    if (y + th > window.innerHeight - 8) y = Math.max(8, anchor.top - th - 8);
    tip.style.left = x + 'px';
    tip.style.top = y + 'px';
  }
  const hideTooltip = () => { if (floatTip) floatTip.hidden = true; };
  // What a player did in one game, in a line: points for skaters, saves for goalies.
  function statLine(r) {
    if (r.pos === 'G') return r.SV + ' saves on ' + r.SA + ' shots · ' + r.GA + ' GA vs ' + r.xGA + ' expected · TOI ' + r.toi;
    const a = (+r.A1 || 0) + (+r.A2 || 0), g = +r.G || 0;
    return g + ' G, ' + a + ' A (' + (g + a) + (g + a === 1 ? ' pt' : ' pts') + ') · ' + r.SOG + ' SOG' +
      (r.ixG != null && r.ixG !== '' ? ' · ' + fmt2(+r.ixG) + ' xG' : '') + ' · TOI ' + r.toi;
  }
  const pctLine = (r) => (r.pct === '' || r.pct == null ? null : 'Better than ' + Math.round(+r.pct) + '% of ' + ({ G: 'goalie', D: 'defenseman' }[r.pos] || 'forward') + ' games this season');
  // Index a dataset once per load instead of filtering 11,000 rows on every redraw.
  const indexCache = new WeakMap();
  function groupOf(rows, name, keyFn) {
    let m = indexCache.get(rows);
    if (!m) { m = {}; indexCache.set(rows, m); }
    return m[name] || (m[name] = d3.group(rows, keyFn));
  }
  // Remember what each drawing was last built from, so a team change only updates what depends on the team.
  const builtFrom = new WeakMap();
  function unchanged(el, key) {
    const prev = builtFrom.get(el);
    builtFrom.set(el, key);
    return !!prev && el.childNodes.length > 0 && prev.length === key.length && prev.every((v, i) => v === key[i]);
  }
  const state = { game: null, upset: null, team: null, player: null };
  function syncTeam() {
    if (state.team !== team()) { state.team = team(); state.game = null; state.upset = null; state.player = null; }
  }

  dash.calc('season', {
    title: 'Season averages by player',
    description: 'Rating now (running estimate after the latest game) and where it started the season, games played, average, last-5 average, best and worst per-game score, change (last 5 minus season), spread, and play-driving rating for each player on each team.',
    inputs: ['ratings', 'players'],
    fn: (ratings, players) => {
      const byPlayer = new Map();
      const startOf = new Map((players || []).map((p) => [p.player_id, p]));
      for (const r of ratings) {
        const key = r.team + ',' + r.player_id;
        if (!byPlayer.has(key)) byPlayer.set(key, { team: r.team, player_id: r.player_id, name: r.name, pos: r.pos, games: [] });
        byPlayer.get(key).games.push({ date: r.date + r.game_id, rating: +r.rating, exp: r.exp === '' || r.exp == null ? null : +r.exp, form: r.form, form_sd: r.form_sd, drive: r.drive });
        byPlayer.get(key).pos = r.pos;
      }
      const num = (v) => (v === '' || v == null ? null : +v);
      const round2 = (x) => Math.round(x * 100) / 100;
      const mean = (a) => a.reduce((s, x) => s + x, 0) / a.length;
      return [...byPlayer.values()].map((p) => {
        const ratingsInOrder = p.games.sort((a, b) => (a.date < b.date ? -1 : 1)).map((g) => g.rating);
        const last = p.games[p.games.length - 1];
        const info = startOf.get(p.player_id) || {};
        const now = num(last.form), start = num(info.form_start);
        const withExp = p.games.filter((g) => g.exp != null);
        return {
          vs_exp: withExp.length ? Math.round(mean(withExp.map((g) => g.rating - g.exp)) * 10) / 10 : null,
          rating: now, rating_sd: num(last.form_sd), start, since_start: now != null && start != null ? Math.round((now - start) * 10) / 10 : null,
          drive: num(last.drive), adj_net: num(info.adj_net),
          team: p.team, player_id: p.player_id, name: p.name, pos: p.pos, gp: ratingsInOrder.length,
          avg: round2(mean(ratingsInOrder)), last5: round2(mean(ratingsInOrder.slice(-5))),
          best: Math.max(...ratingsInOrder), worst: Math.min(...ratingsInOrder), group: p.pos === 'G' ? 'G' : (p.pos === 'D' ? 'D' : 'F'),
          delta: round2(mean(ratingsInOrder.slice(-5)) - mean(ratingsInOrder)),
          spread: round2(Math.sqrt(mean(ratingsInOrder.map((x) => (x - mean(ratingsInOrder)) ** 2)))),
        };
      }).sort((a, b) => (b.rating ?? b.avg) - (a.rating ?? a.avg));
    },
  });

  dash.calc('groupAvg', {
    title: 'Averages by division and conference',
    description: 'For each conference and division: teams, points percentage, average team game score (skater scores weighted by ice time, averaged over every game), average skater rating (5+ games), the team with the best average game score and the top-rated player.',
    inputs: ['teamGames', 'season', 'standings'],
    fn: (teamGames, season, standingsRows) => {
      const info = new Map(standingsRows.map((r) => [r.team, r]));
      const gameAvg = d3.rollup(teamGames, (v) => d3.mean(v, (g) => g.team_rating), (g) => g.team);
      const confs = d3.sort(d3.groups(standingsRows, (r) => r.conference), (g) => g[0]);
      const order = ['Atlantic', 'Metropolitan', 'Central', 'Pacific'];
      const out = [];
      const row = (name, kind, teams) => {
        const codes = new Set(teams.map((t) => t.team));
        const sk = season.filter((p) => codes.has(p.team) && p.group !== 'G' && p.gp >= 5 && p.rating != null);
        const top = d3.greatest(season.filter((p) => codes.has(p.team) && p.gp >= 5 && p.rating != null), (p) => p.rating);
        const best = d3.greatest(teams, (t) => gameAvg.get(t.team) ?? -1);
        const gp = d3.sum(teams, (t) => +t.gp);
        out.push({
          name, kind, teams: teams.length,
          pts_pct: gp ? Math.round(d3.sum(teams, (t) => +t.pts) / (2 * gp) * 1000) / 10 : null,
          avg_game: Math.round(d3.mean(teams, (t) => gameAvg.get(t.team)) * 10) / 10,
          avg_rating: sk.length ? Math.round(d3.mean(sk, (p) => p.rating) * 10) / 10 : null,
          best_team: best ? best.team : '', best_team_game: best ? Math.round(gameAvg.get(best.team) * 10) / 10 : null,
          top_player: top ? top.name + ' (' + top.team + ')' : '', top_rating: top ? top.rating : null,
        });
      };
      row('All teams', 'league', standingsRows);
      for (const [conf, rs] of confs) {
        row(conf, 'conference', rs);
        for (const [div, drs] of d3.sort(d3.groups(rs, (r) => r.division), (g) => order.indexOf(g[0]))) row(div, 'division', drs);
      }
      return out;
    },
  });

  dash.draw('groupRows', (tb) => {
    const d = dash.data('groupAvg');
    tb.replaceChildren();
    if (d.status !== 'ok' || !d.data) return;
    for (const r of d.data) {
      const tr = document.createElement('tr');
      const key = r.kind === 'league' ? '' : r.name;
      tr.className = 'pick' + (r.kind !== 'division' ? ' conf' : '') + (!team() && group() === key ? ' on' : '');
      tr.tabIndex = 0;
      const td = (txt, cls) => { const c = document.createElement('td'); if (cls) c.className = cls; c.textContent = txt; tr.appendChild(c); return c; };
      td(r.kind === 'conference' ? r.name + ' Conference' : (r.kind === 'league' ? 'Whole league' : r.name), 'l' + (r.kind === 'division' ? ' ind' : ''));
      td(String(r.teams)); td(r.pts_pct == null ? '—' : fmt1(r.pts_pct));
      const g = document.createElement('td'); g.appendChild(chip(r.avg_game, fmt1(r.avg_game))); tr.appendChild(g);
      const a = document.createElement('td'); a.appendChild(r.avg_rating == null ? document.createTextNode('—') : chip(r.avg_rating, fmt1(r.avg_rating))); tr.appendChild(a);
      td(r.best_team ? r.best_team + ' · ' + fmt1(r.best_team_game) : '—', 'l');
      td(r.top_player ? r.top_player + ' · ' + fmt0(r.top_rating) : '—', 'l');
      const go = () => pickGroup(key);
      tr.addEventListener('click', go);
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
      tb.appendChild(tr);
    }
  });

  dash.calc('summary', {
    title: 'Headline numbers per team',
    description: 'For each team: games rated, the leading regular (played at least half the games) and the top-rated player in its latest game.',
    inputs: ['ratings', 'season'],
    fn: (ratings, season) => {
      const out = [];
      for (const [teamCode, rows] of d3.group(ratings, (r) => r.team)) {
        const games = new Set(rows.map((r) => r.game_id)).size;
        const players = season.filter((p) => p.team === teamCode);
        const regulars = players.filter((p) => p.gp >= games / 2);
        const leader = (regulars.length ? regulars : players)[0] || {};
        const lastDate = d3.max(rows, (r) => r.date);
        const last = rows.filter((r) => r.date === lastDate);
        const best = last.reduce((a, b) => (+b.rating > +a.rating ? b : a), last[0]);
        out.push({
          team: teamCode, games, leader: leader.name, leader_avg: leader.avg,
          last_date: lastDate, last_opp: best.opp, last_home: best.home, last_score: best.score, last_result: best.result,
          last_best: best.name, last_best_rating: +best.rating,
        });
      }
      return out;
    },
  });

  function mark(tag, source, field, where, text) {
    const el = document.createElement(tag);
    el.dataset.source = source; el.dataset.field = field; el.dataset.where = where;
    el.textContent = text;
    return el;
  }
  function summary() {
    const s = dash.data('summary');
    return s.status === 'ok' && s.data ? s.data.find((r) => r.team === team()) || null : null;
  }
  function gameLabel(r) {
    const d = parseDate(r.date || r.last_date);
    const home = String(r.home ?? r.last_home) === 'True';
    return (d ? dateFmt(d) : '') + ', ' + (r.result || r.last_result) + ' ' + (r.score || r.last_score) + (home ? ' vs ' : ' at ') + (r.opp || r.last_opp);
  }
  const textDraw = (name, pick) => dash.draw(name, (el) => {
    const s = summary();
    el.textContent = s ? pick(s) : '—';
  });
  const markDraw = (name, field, show) => dash.draw(name, (el) => {
    const s = summary();
    if (!s) { el.textContent = '—'; return; }
    el.replaceChildren(mark('b', 'summary', field, 'team=' + encodeURIComponent(s.team), show(s[field])));
  });
  textDraw('leader', (s) => s.leader);
  textDraw('teamName', (s) => s.team);
  markDraw('leaderAvg', 'leader_avg', fmt0);
  markDraw('games', 'games', String);
  textDraw('lastGame', (s) => gameLabel(s));
  textDraw('lastBest', (s) => s.last_best);
  markDraw('lastBestRating', 'last_best_rating', fmt0);

  function chip(v, text) {
    const span = document.createElement('span');
    span.className = 'hr-chip';
    span.style.background = hrColor(v);
    span.textContent = text ?? (v == null ? '—' : fmt0(v));
    return span;
  }

  dash.draw('seasonRows', (tb) => {
    const s = dash.data('season');
    if (s.status === 'ok' && s.data && unchanged(tb, [s.data, team(), group(), dash.data('summary').data])) return;
    tb.replaceChildren();
    if (s.status !== 'ok' || !s.data) return;
    const list = team() ? teamPlayers() : teamPlayers().filter((p) => p.gp >= leagueMinGames()).slice(0, 50);
    for (const p of list) {
      const tr = document.createElement('tr');
      tr.dataset.key = p.team + ',' + p.player_id;
      const td = (txt, cls) => { const c = document.createElement('td'); if (cls) c.className = cls; c.textContent = txt; tr.appendChild(c); return c; };
      td(p.name, 'l'); td(p.team, 'l'); td(p.pos, 'l'); td(String(p.gp));
      const rt = p.rating ?? p.avg;
      const cell = document.createElement('td');
      const wrap = document.createElement('span'); wrap.className = 'hr-bar';
      const bar = document.createElement('i'); const fill = document.createElement('b');
      fill.style.width = rt + '%';
      bar.appendChild(fill); wrap.append(bar, rchip(rt));
      cell.appendChild(wrap); tr.appendChild(cell);
      if (p.rating_sd != null) cell.title = 'Likely range ' + fmt0(Math.max(0, rt - p.rating_sd)) + '–' + fmt0(Math.min(100, rt + p.rating_sd));
      if (p.since_start == null) td('—'); else td((p.since_start > 0 ? '+' : '') + fmt1(p.since_start), p.since_start >= 1 ? 'pos' : (p.since_start <= -1 ? 'neg' : ''));
      const avg = document.createElement('td'); avg.appendChild(chip(p.avg, fmt0(p.avg))); tr.appendChild(avg);
      if (p.vs_exp == null) td('—'); else td((p.vs_exp > 0 ? '+' : '') + fmt1(p.vs_exp), p.vs_exp >= 3 ? 'pos' : (p.vs_exp <= -3 ? 'neg' : ''));
      const l5 = document.createElement('td'); l5.appendChild(chip(p.last5, fmt0(p.last5))); tr.appendChild(l5);
      if (p.drive == null) td('—'); else { const d = document.createElement('td'); d.appendChild(rchip(p.drive)); tr.appendChild(d); }
      tr.className = 'pick' + (state.player === p.player_id ? ' on' : ''); tr.tabIndex = 0;
      tr.addEventListener('click', () => openPlayer(p.player_id, tr));
      tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPlayer(p.player_id, tr); } });
      tb.appendChild(tr);
    }
  });

  dash.draw('legend', (el) => {
    el.replaceChildren();
    const lab = document.createElement('span'); lab.textContent = 'Rating'; el.appendChild(lab);
    for (const [v, t] of [[10, '0–20 rough'], [35, '30–40'], [50, '50 average'], [65, '60–70'], [85, '80+ standout']]) el.appendChild(chip(v, t));
  });

  function teamRows() {
    const d = dash.data('ratings');
    return d.status === 'ok' && d.data ? groupOf(d.data, 'team', (r) => r.team).get(team()) || [] : null;
  }

  dash.draw('heat', (el) => {
    const d = dash.data('ratings');
    const s = dash.data('season');
    if (d.status === 'ok' && s.status === 'ok' && s.data && unchanged(el, [d.data, s.data, team()])) return;
    el.replaceChildren();
    if (d.status === 'error') { el.textContent = 'Failed to load'; return; }
    const rows = teamRows();
    if (!rows || s.status !== 'ok' || !s.data) { el.textContent = '—'; return; }
    const games = d3.sort(d3.groups(rows, (r) => r.game_id), (g) => g[1][0].date).map(([id, rs]) => ({ id, r: rs[0] }));
    const cell = new Map(rows.map((r) => [r.game_id + '|' + r.player_id, r]));
    const table = document.createElement('table');
    const thead = table.createTHead().insertRow();
    const corner = document.createElement('th'); corner.className = 'nm'; corner.textContent = 'Player'; thead.appendChild(corner);
    for (const g of games) {
      const th = document.createElement('th');
      const d0 = parseDate(g.r.date);
      const res = g.r.result.split(' ')[0];
      th.append(d0 ? dateFmt(d0) : '', document.createElement('br'), (String(g.r.home) === 'True' ? '' : '@') + g.r.opp, document.createElement('br'));
      const rs = document.createElement('span'); rs.textContent = res; rs.className = res === 'W' ? 'w' : 'lo'; th.appendChild(rs);
      thead.appendChild(th);
    }
    const tbody = table.createTBody();
    for (const p of teamPlayers()) {
      const tr = tbody.insertRow();
      const nm = document.createElement('th'); nm.className = 'nm'; nm.textContent = p.name; tr.appendChild(nm);
      for (const g of games) {
        const r = cell.get(g.id + '|' + p.player_id);
        const td = tr.insertCell();
        td.className = 'c' + (r ? '' : ' empty');
        if (!r) { td.textContent = '·'; continue; }
        const v = +r.rating;
        td.textContent = fmt0(v);
        td.style.background = hrColor(v);
        td.tabIndex = 0;
        td.dataset.source = 'ratings'; td.dataset.field = 'rating';
        td.dataset.where = 'game_id=' + r.game_id + '&player_id=' + r.player_id;
        const show = () => showTooltip(td.getBoundingClientRect(), [
          r.name + ' · ' + fmt0(v), gameLabel(r),
          statLine(r) + (r.pos === 'G' ? '' : ' · 5v5 on ice: xG ' + r.xGF5 + '–' + r.xGA5 + ', attempts ' + r.CF + '–' + r.CA),
          pctLine(r)].filter(Boolean));
        td.addEventListener('mouseenter', show);
        td.addEventListener('focus', show);
        td.addEventListener('click', show);
        td.addEventListener('mouseleave', hideTooltip);
        td.addEventListener('blur', hideTooltip);
      }
    }
    el.append(table);
  });

  function gamesList() {
    const rows = teamRows();
    if (!rows) return [];
    return d3.sort(d3.groups(rows, (r) => r.game_id), (g) => g[1][0].date).reverse().map(([id, rs]) => ({ id, r: rs[0] }));
  }
  function currentGame() {
    syncTeam();
    const list = gamesList();
    return list.find((g) => g.id === state.game) || list[0] || null;
  }
  function gameInfo(id) {
    const g = dash.data('games');
    return g.status === 'ok' ? g.data.find((r) => r.game_id === id) || null : null;
  }
  function link(text, url) {
    const a = document.createElement('a');
    a.textContent = text; a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer';
    return a;
  }

  dash.draw('gamePick', (sel) => {
    const list = gamesList();
    sel.replaceChildren(...list.map((g) => new Option(gameLabel(g.r), g.id)));
    const cur = currentGame();
    if (cur) sel.value = cur.id;
    sel.onchange = () => {
      state.game = sel.value;
      dash.draw('gameLinks'); dash.draw('gameFlow'); dash.draw('gameSkaters'); dash.draw('gameGoalies'); dash.draw('gameLines');
    };
  });

  dash.draw('gameLinks', (el) => {
    const g = currentGame();
    const info = g && gameInfo(g.id);
    const url = info && safeUrl(info.gamecenter_url);
    if (!url) { el.textContent = '—'; return; }
    el.replaceChildren(link('Recap and highlights on NHL.com', url));
  });

  function gameRows(goalies) {
    const g = currentGame(); const rows = teamRows();
    if (!rows || !g) return [];
    return rows.filter((r) => r.game_id === g.id && (r.pos === 'G') === goalies).sort((a, b) => +b.rating - +a.rating);
  }
  function fillRows(tb, rows, cols) {
    tb.replaceChildren();
    for (const r of rows) {
      const tr = document.createElement('tr');
      tr.dataset.key = r.game_id + ',' + r.player_id;
      for (const c of cols) {
        const td = document.createElement('td');
        if (c === 'name' || c === 'pos') td.className = 'l';
        if (c === 'rating') td.appendChild(chip(+r.rating));
        else td.textContent = r[c] === '' || r[c] == null ? '—' : r[c];
        tr.appendChild(td);
      }
      tb.appendChild(tr);
    }
  }
  dash.draw('gameSkaters', (tb) => fillRows(tb, gameRows(false),
    ['name', 'pos', 'toi', 'rating', 'G', 'A1', 'A2', 'SOG', 'ixG', 'BLK', 'CF', 'CA', 'GF', 'GA', 'PD', 'PT', 'FOW', 'FOL']));
  dash.draw('gameGoalies', (tb) => fillRows(tb, gameRows(true),
    ['name', 'toi', 'rating', 'SA', 'SV', 'GA', 'xGA', 'decision']));

  // ---------------------------------------------------------------- trends
  dash.calc('rolling', {
    title: 'Rolling five-game average',
    description: "Each player's rating in every game, with the average of that game and the four before it.",
    inputs: ['ratings'],
    fn: (ratings) => {
      const out = [];
      for (const rows of d3.group(ratings, (r) => r.team + ',' + r.player_id).values()) {
        const games = rows.slice().sort((a, b) => (a.date < b.date ? -1 : 1));
        games.forEach((r, i) => {
          const window5 = games.slice(Math.max(0, i - 4), i + 1);
          out.push({
            team: r.team, player_id: r.player_id, game_id: r.game_id, date: r.date, opp: r.opp, home: r.home,
            result: r.result, score: r.score, rating: +r.rating, pct: r.pct, exp: r.exp === '' || r.exp == null ? null : +r.exp,
            pos: r.pos, toi: r.toi, G: +r.G || 0, A1: +r.A1 || 0, A2: +r.A2 || 0, SOG: r.SOG,
            SV: r.SV, SA: r.SA, GA: r.GA, xGA: r.xGA, ixG: r.ixG, xgs: r.xgs, gs: r.gs, PM: r.PM,
            form: r.form === '' || r.form == null ? null : +r.form, form_sd: r.form_sd === '' || r.form_sd == null ? null : +r.form_sd,
            roll5: Math.round(d3.mean(window5, (x) => +x.rating) * 100) / 100,
          });
        });
      }
      return out;
    },
  });

  dash.calc('teamGames', {
    title: 'Team rating per game',
    description: "Each team's skater ratings in a game, averaged with ice time as the weight, plus a rolling five-game average.",
    inputs: ['ratings'],
    fn: (ratings) => {
      const seconds = (toi) => { const [m, s] = String(toi).split(':'); return +m * 60 + +s; };
      const out = [];
      for (const rows of d3.group(ratings, (r) => r.team).values()) {
        const games = [];
        for (const g of d3.group(rows, (r) => r.game_id).values()) {
          const skaters = g.filter((r) => r.pos !== 'G');
          const toi = d3.sum(skaters, (r) => seconds(r.toi));
          const r0 = g[0];
          games.push({
            team: r0.team, game_id: r0.game_id, date: r0.date, opp: r0.opp, home: r0.home, score: r0.score, result: r0.result,
            team_rating: Math.round(d3.sum(skaters, (r) => seconds(r.toi) * +r.rating) / toi * 100) / 100,
          });
        }
        games.sort((a, b) => (a.date < b.date ? -1 : 1));
        games.forEach((g, i) => { g.roll5 = Math.round(d3.mean(games.slice(Math.max(0, i - 4), i + 1), (x) => x.team_rating) * 100) / 100; });
        out.push(...games);
      }
      return out;
    },
  });

  dash.calc('teamForm', {
    title: 'Team form, start vs now',
    description: "Each team's average game rating in its first five and last five games, and its best and worst game.",
    inputs: ['teamGames'],
    fn: (teamGames) => {
      const out = [];
      for (const games of d3.group(teamGames, (g) => g.team).values()) {
        const round2 = (x) => Math.round(x * 100) / 100;
        const best = games.reduce((a, b) => (b.team_rating > a.team_rating ? b : a));
        const worst = games.reduce((a, b) => (b.team_rating < a.team_rating ? b : a));
        out.push({
          team: games[0].team, games: games.length,
          first5: round2(d3.mean(games.slice(0, 5), (g) => g.team_rating)),
          last5: round2(d3.mean(games.slice(-5), (g) => g.team_rating)),
          best_rating: best.team_rating, best_opp: best.opp, best_home: best.home, best_date: best.date, best_score: best.score, best_result: best.result,
          worst_rating: worst.team_rating, worst_opp: worst.opp, worst_home: worst.home, worst_date: worst.date, worst_score: worst.score, worst_result: worst.result,
        });
      }
      return out;
    },
  });

  const reduceMotion = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
  // Open (or close) a player's chart. The row that was clicked stays exactly where it was on screen.
  function openPlayer(id, anchor) {
    const before = anchor && anchor.isConnected ? anchor.getBoundingClientRect().top : null;
    const from = anchor && anchor.closest ? anchor.closest('.psplit') : null;
    // Same player clicked again in the same table: close. Same player from the other table: move the panel there.
    const moving = from && from.id !== panelHome && state.player === id;
    if (from) panelHome = from.id;
    state.player = state.player === id && !moving ? null : id;
    markPlayerRows();
    syncPlayerPanel();
    dash.draw('playerStats'); dash.draw('playerName');
    ['playerGrid', 'playerText', 'playerChart', 'playerShots', 'hotRows'].forEach((n) => dash.draw(n));
    if (before != null && anchor.isConnected) {
      const shift = anchor.getBoundingClientRect().top - before;
      if (Math.abs(shift) > 1) window.scrollBy(0, shift);
    }
    const split = document.getElementById(panelHome);
    const s = document.getElementById('player-trend');
    if (!state.player || !s || !split) return;
    // Side by side (wide screens) the chart is already next to the row; stacked (phones) bring it into view.
    if (getComputedStyle(split).display !== 'grid') {
      const r = s.getBoundingClientRect();
      if (r.top > innerHeight - 120 || r.bottom < 160) s.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
    }
  }
  // The chart panel opens beside the table that was clicked (Players or Who's trending).
  let panelHome = 'split-season';
  function syncPlayerPanel() {
    const has = !!currentPlayer();
    const home = document.getElementById(panelHome) || document.getElementById('split-season');
    const panel = document.getElementById('player-trend');
    if (panel && home && panel.parentElement !== home) home.appendChild(panel);
    document.querySelectorAll('.psplit').forEach((el) => el.classList.toggle('has-player', has && el === home));
  }
  document.querySelectorAll('#pt-close').forEach((b) => b.addEventListener('click', () => { if (state.player) openPlayer(state.player); }));
  function markPlayerRows() {
    document.querySelectorAll('#season tbody tr').forEach((tr) => tr.classList.toggle('on', !!state.player && tr.dataset.key.split(',')[1] === String(state.player)));
  }
  document.querySelectorAll('.hr-sw-roll').forEach((el) => { el.style.background = dash.colors[0]; });

  // The selected team's players, or with no team picked, every player in the league.
  function teamPlayers() {
    const s = dash.data('season');
    if (s.status !== 'ok' || !s.data) return [];
    if (team()) return groupOf(s.data, 'team', (p) => p.team).get(team()) || [];
    return group() ? s.data.filter((p) => inScope(p.team)) : s.data;
  }
  // League view: the season's leaders, players with at least half of a team's games so far.
  function leagueMinGames() {
    const s = dash.data('summary');
    const most = s.status === 'ok' && s.data ? d3.max(s.data, (t) => t.games) : 0;
    return Math.max(1, Math.floor(most / 2));
  }
  function currentPlayer() {
    syncTeam();
    if (!state.player) return null;                           // nothing until someone is picked
    const matches = teamPlayers().filter((p) => p.player_id === state.player);
    return d3.greatest(matches, (p) => p.gp) || null;      // a traded player: the team he played most for
  }

  // A line chart of 0-10 ratings over the season: dots per game, a rolling-average line, a reference line at 5.
  function ratingChart(el, pts, opts) {
    el.replaceChildren();
    if (!pts.length) { el.textContent = '—'; return; }
    const width = Math.max(280, el.clientWidth || 600);
    const height = 250;
    const svg = d3.create('svg').attr('viewBox', `0 0 ${width} ${height}`).attr('width', '100%')
      .attr('role', 'img').attr('aria-label', opts.label);
    const yTicks = [0, 20, 40, 60, 80, 100];
    const probe = svg.append('g').attr('class', 'tick');
    el.appendChild(svg.node());
    const tw = d3.max(yTicks, (t) => { const n = probe.append('text').text(t).node(); return n.getComputedTextLength(); }) || 14;
    probe.remove();
    const m = { top: 12, right: opts.right ? 34 : 16, bottom: 26, left: Math.ceil(tw) + 18 };
    const x = d3.scaleUtc().domain(d3.extent(pts, (p) => p.d)).range([m.left, width - m.right]);
    if (pts.length === 1) x.domain([d3.utcDay.offset(pts[0].d, -1), d3.utcDay.offset(pts[0].d, 1)]);
    const y = d3.scaleLinear().domain([0, 100]).range([height - m.bottom, m.top]);

    svg.append('g').attr('transform', `translate(${m.left},0)`)
      .call(d3.axisLeft(y).tickValues(yTicks).tickSize(-(width - m.left - m.right)).tickPadding(8));
    if (opts.right) {   // the rating's own 0-100 scale
      const ra = svg.append('g').attr('transform', `translate(${width - m.right},0)`)
        .call(d3.axisRight(y).tickValues(yTicks).tickFormat((t) => t * 10).tickSize(0).tickPadding(6));
      ra.selectAll('text').style('fill', dash.colors[0]);
      ra.select('.domain').remove();
    }
    const xTickCount = Math.max(2, Math.floor((width - m.left - m.right) / 120));
    svg.append('g').attr('transform', `translate(0,${height - m.bottom})`)
      .call(d3.axisBottom(x).ticks(Math.min(xTickCount, pts.length)).tickFormat(d3.utcFormat('%b %-d')).tickSize(0).tickPadding(10));

    svg.append('line').attr('x1', m.left).attr('x2', width - m.right).attr('y1', y(50)).attr('y2', y(50))
      .style('stroke', 'var(--cds-chart-reference)').style('stroke-width', 1.5).style('stroke-dasharray', '5 4');

    if (pts.length > 1 && pts.every((p) => p.lo != null)) {
      svg.append('path').datum(pts).attr('d', d3.area().x((p) => x(p.d)).y0((p) => y(p.lo)).y1((p) => y(p.hi)).curve(d3.curveMonotoneX))
        .style('fill', dash.colors[0]).style('opacity', 0.14);
    }
    svg.append('path').datum(pts).attr('d', d3.line().x((p) => x(p.d)).y((p) => y(p.v)))
      .style('fill', 'none').style('stroke', 'var(--cds-chart-muted)').style('stroke-width', 1);
    const roll = svg.append('path').datum(pts).attr('d', d3.line().x((p) => x(p.d)).y((p) => y(p.roll)))
      .style('fill', 'none').style('stroke', dash.colors[0]).style('stroke-width', 2.5).style('stroke-linejoin', 'round');
    svg.append('g').selectAll('circle').data(pts).join('circle')
      .attr('cx', (p) => x(p.d)).attr('cy', (p) => y(p.v)).attr('r', 4.5)
      .style('fill', (p) => p.fill).style('stroke', (p) => p.stroke || 'var(--color-fg-muted)').style('stroke-width', 1.5);
    const last = pts[pts.length - 1];
    svg.append('circle').attr('cx', x(last.d)).attr('cy', y(last.roll)).attr('r', 4)
      .style('fill', dash.colors[0]).style('stroke', 'var(--color-panel)').style('stroke-width', 2);

    if (!el.dataset.animated && !reduceMotion()) {
      el.dataset.animated = '1';
      const len = roll.node().getTotalLength();
      roll.style('stroke-dasharray', `${len} ${len}`).style('stroke-dashoffset', len)
        .transition().duration(900).ease(d3.easeCubicOut).style('stroke-dashoffset', 0);
    }

    const focus = svg.append('circle').attr('r', 7).style('fill', 'none').style('stroke', 'var(--color-fg)').style('stroke-width', 1.5).style('display', 'none');
    const show = (event) => {
      const [mx] = d3.pointer(event, svg.node());
      const sx = mx * width / svg.node().getBoundingClientRect().width;
      const p = d3.least(pts, (q) => Math.abs(x(q.d) - sx));
      if (!p) return;
      focus.style('display', null).attr('cx', x(p.d)).attr('cy', y(p.v));
      showTooltip(focus.node().getBoundingClientRect(), [opts.title(p), ...opts.lines(p)]);
    };
    svg.append('rect').attr('x', m.left).attr('y', m.top).attr('width', width - m.left - m.right).attr('height', height - m.top - m.bottom)
      .style('fill', 'transparent')
      .on('pointermove', show).on('pointerdown', show)
      .on('pointerleave', () => { hideTooltip(); focus.style('display', 'none'); });
  }

  const sign = (v) => (v > 0 ? '+' : '') + fmt1(v);

  // Method notes filled from the model's own numbers (nhl_meta.json).
  dash.draw('methodXg', (el) => {
    const m = dash.data('meta');
    const xg = m.status === 'ok' && m.data ? m.data.xg : null;
    if (!xg || !xg.frozen) return;
    const seasons = xg.trained_on.map((s) => s.slice(0, 4) + '–' + s.slice(6, 8));
    el.textContent = 'the ' + seasons.join(' and ') + ' NHL seasons';
  });
  dash.draw('methodChecks', (el) => {
    const m = dash.data('meta');
    const md = m.status === 'ok' && m.data ? m.data.model : null;
    if (!md) { el.textContent = ''; return; }
    const sh = md.checks.split_half || {};
    const r = (k) => (sh[k] ? sh[k][0].toFixed(2) : '?');
    const parts = ['How well it holds up: ',
      'splitting last season into odd and even games, a player\'s average xG Game Score in one half matches the other half with a correlation of ' + r('xG Game Score per game') +
      ' (published Game Score ' + r('Game Score per game') + '; goals per 60 alone ' + r('goals per 60') + ', expected goals per 60 ' + r('ixG per 60') + ').'];
    if (md.xg_check) parts.push(' On this season\'s shots, which it never saw, the xG model ranks goals above non-goals ' + Math.round(md.xg_check.auc * 100) + '% of the time (AUC ' + md.xg_check.auc.toFixed(2) + ').');
    const f = md.filters && md.filters.form && md.filters.form.check;
    if (f) parts.push(' This season, the rating before each game predicts that game\'s score with a correlation of ' + f.corr_rating_vs_next_game.toFixed(2) +
      ', against ' + f.corr_season_avg_vs_next_game.toFixed(2) + ' for the player\'s season-to-date average. Single games stay noisy either way.');
    el.textContent = parts.join('');
  });
  document.querySelectorAll('details.how a[href="#method"]').forEach((a) => a.addEventListener('click', () => {
    const d = document.getElementById('method'); if (d) d.open = true;
  }));

  dash.draw('teamTrendText', (el) => {
    const f = dash.data('teamForm');
    const row = f.status === 'ok' && f.data ? f.data.find((r) => r.team === team()) : null;
    if (!row) { el.textContent = '—'; return; }
    const W = 'team=' + encodeURIComponent(row.team);
    const diff = row.last5 - row.first5;
    const dir = Math.abs(diff) < 1.5 ? 'about the same as' : (diff > 0 ? 'up from' : 'down from');
    const bd = parseDate(row.best_date), wd = parseDate(row.worst_date);
    el.replaceChildren(
      row.team + "'s team rating over the last five games is ", mark('b', 'teamForm', 'last5', W, fmt0(row.last5)), ', ' + dir + ' ',
      mark('span', 'teamForm', 'first5', W, fmt0(row.first5)), ' in the first five. Best game: ',
      mark('span', 'teamForm', 'best_rating', W, fmt0(row.best_rating)), ' (' + row.best_result + ' ' + row.best_score + (String(row.best_home) === 'True' ? ' vs ' : ' at ') + row.best_opp + ', ' + (bd ? dateFmt(bd) : '') + '). Worst: ',
      mark('span', 'teamForm', 'worst_rating', W, fmt0(row.worst_rating)), ' (' + row.worst_result + ' ' + row.worst_score + (String(row.worst_home) === 'True' ? ' vs ' : ' at ') + row.worst_opp + ', ' + (wd ? dateFmt(wd) : '') + ').');
  });

  dash.draw('teamChart', (el) => {
    const d = dash.data('teamGames');
    if (d.status === 'error') { el.textContent = 'Failed to load'; return; }
    if (d.status !== 'ok' || !d.data) { el.textContent = '—'; return; }
    const pts = (groupOf(d.data, 'team', (g) => g.team).get(team()) || []).map((g) => ({
      d: parseDate(g.date), v: g.team_rating, roll: g.roll5, g,
      fill: g.result.startsWith('W') ? 'var(--color-ok)' : 'var(--color-bad)', stroke: 'var(--color-panel)',
    }));
    ratingChart(el, pts, {
      label: team() + ' team rating by game this season, with a five-game rolling average',
      title: (p) => p.g.result + ' ' + p.g.score + (String(p.g.home) === 'True' ? ' vs ' : ' at ') + p.g.opp,
      lines: (p) => [longDate(p.d), 'Team rating ' + fmt0(p.v) + ' · 5-game average ' + fmt0(p.roll)],
    });
  });

  dash.draw('playerText', (el) => {
    const p = currentPlayer();
    if (!p) { el.textContent = 'Click a player in the table to chart their season game by game. Click again to clear.'; return; }
    const W = 'team=' + encodeURIComponent(p.team) + '&player_id=' + encodeURIComponent(p.player_id);
    const players = teamPlayers().filter((q) => q.gp >= 6);
    const medianSpread = d3.median(players, (q) => q.spread);
    const peers = team() ? 'the team' : (group() ? 'the ' + scopeName() : 'the league');
    const parts = [];
    if (p.rating != null) {
      parts.push(p.name + "'s rating is ", mark('b', 'season', 'rating', W, fmt0(p.rating)));
      if (p.start != null) parts.push(' (started the season at ', mark('span', 'season', 'start', W, fmt0(p.start)), ')');
      parts.push('. ');
    }
    parts.push(
      (p.rating != null ? 'Game scores have averaged ' : p.name + ' has averaged '), mark('b', 'season', 'avg', W, fmt0(p.avg)), ' over ', mark('span', 'season', 'gp', W, String(p.gp)),
      ' games, ranging from ', mark('span', 'season', 'worst', W, fmt0(p.worst)), ' to ', mark('span', 'season', 'best', W, fmt0(p.best)), '. ');
    if (p.gp >= 6) {
      const word = Math.abs(p.delta) < 2.5 ? 'level with' : (p.delta > 0 ? 'above' : 'below');
      parts.push('The last five games average ', mark('b', 'season', 'last5', W, fmt0(p.last5)), ', ' + word + ' the season (',
        mark('span', 'season', 'delta', W, sign(p.delta)), '). ');
      if (medianSpread != null) {
        parts.push('Game-to-game spread is ', mark('span', 'season', 'spread', W, fmt0(p.spread)),
          p.spread > medianSpread * 1.15 ? ', streakier than most of ' + peers + '.' : (p.spread < medianSpread * 0.85 ? ', steadier than most of ' + peers + '.' : ', typical for ' + peers + '.'));
      }
    } else {
      parts.push('Too few games yet to call a trend.');
    }
    el.replaceChildren(...parts);
  });

  dash.draw('playerName', (el) => {
    const p = currentPlayer();
    el.textContent = p ? p.name + (team() ? '' : ' · ' + p.team) + ' · ' + p.pos : 'Player';
  });

  // The picked player's season totals, under the chart.
  dash.draw('playerStats', (el) => {
    const p = currentPlayer();
    const d = dash.data('rolling');
    el.replaceChildren();
    if (!p || d.status !== 'ok' || !d.data) return;
    const rows = groupOf(d.data, 'teamPlayer', (r) => r.team + ',' + r.player_id).get(p.team + ',' + p.player_id) || [];
    if (!rows.length) return;
    const sum = (f) => d3.sum(rows, (r) => +r[f] || 0);
    const secs = d3.sum(rows, (r) => { const [m, s_] = String(r.toi).split(':'); return +m * 60 + +s_; });
    const toi = (sec) => Math.floor(sec / 60) + ':' + String(Math.round(sec % 60)).padStart(2, '0');
    // Always full rows of six: skaters get two rows, goalies one.
    let tiles;
    if (p.pos === 'G') {
      const sa = sum('SA'), sv = sum('SV'), ga = sum('GA'), xga = sum('xGA');
      tiles = [['Rating', p.rating != null ? fmt0(p.rating) : '—'], ['Avg game', fmt0(p.avg)], ['GP', String(rows.length)],
        ['Save %', sa ? d3.format('.3f')(sv / sa).replace(/^0/, '') : '—'], ['GA / expected', ga + ' / ' + fmt1(xga)],
        ['Saved above exp.', (xga - ga > 0 ? '+' : '') + fmt1(xga - ga)]];
    } else {
      const g = sum('G'), a = sum('A1') + sum('A2'), sog = sum('SOG'), pm = sum('PM');
      tiles = [['Rating', p.rating != null ? fmt0(p.rating) : '—'], ['Avg game', fmt0(p.avg)],
        ['vs expected', p.vs_exp != null ? (p.vs_exp > 0 ? '+' : '') + fmt1(p.vs_exp) : '—'], ['Drive', p.drive != null ? fmt0(p.drive) : '—'],
        ['GP', String(rows.length)], ['TOI / GP', toi(secs / rows.length)],
        ['G', String(g)], ['A', String(a)], ['PTS', String(g + a)], ['+/−', (pm > 0 ? '+' : '') + pm], ['SOG', String(sog)], ['xG', fmt1(sum('ixG'))]];
    }
    for (const [k, v] of tiles) {
      const t = document.createElement('div'); t.className = 'pt-stat';
      const vv = document.createElement('b'); vv.textContent = v;
      const kk = document.createElement('span'); kk.textContent = k;
      t.append(vv, kk); el.appendChild(t);
    }
  });

  dash.draw('playerChart', (el) => {
    syncPlayerPanel();
    const d = dash.data('rolling');
    if (d.status === 'error') { el.textContent = 'Failed to load'; return; }
    const p = currentPlayer();
    if (!p) {
      el.replaceChildren();
      const empty = document.createElement('div'); empty.className = 'hr-empty';
      empty.textContent = 'No player picked yet';
      el.appendChild(empty);
      return;
    }
    if (d.status !== 'ok' || !d.data) { el.textContent = '—'; return; }
    const pts = (groupOf(d.data, 'teamPlayer', (r) => r.team + ',' + r.player_id).get(p.team + ',' + p.player_id) || [])
      .map((r) => {
        const hasForm = r.form != null;
        return { d: parseDate(r.date), v: r.rating, roll: hasForm ? r.form : r.roll5, r, fill: hrColor(r.rating),
          lo: hasForm && r.form_sd != null ? Math.max(0, r.form - r.form_sd) : null,
          hi: hasForm && r.form_sd != null ? Math.min(100, r.form + r.form_sd) : null };
      });
    ratingChart(el, pts, {
      label: p.name + "'s score in each game this season, with the player's rating after each game, both 0-100",
      title: (q) => p.name + ' · game score ' + fmt0(q.v),
      lines: (q) => [longDate(q.d) + ', ' + q.r.result + ' ' + q.r.score + (String(q.r.home) === 'True' ? ' vs ' : ' at ') + q.r.opp,
        statLine(q.r), pctLine(q.r),
        q.r.exp != null ? 'Expected ' + fmt0(q.r.exp) + ' (' + (q.v - q.r.exp >= 0 ? '+' : '') + fmt0(q.v - q.r.exp) + ')' : null,
        q.r.form != null ? 'Rating after this game ' + fmt0(q.r.form) + (q.r.form_sd != null ? ' (likely ' + fmt0(q.lo) + '–' + fmt0(q.hi) + ')' : '') : '5-game average ' + fmt0(q.roll)].filter(Boolean),
    });
  });

  function sparkline(values) {
    const w = 84, h = 22;
    const svg = d3.create('svg').attr('class', 'hr-spark').attr('width', w).attr('height', h).attr('viewBox', `0 0 ${w} ${h}`)
      .attr('role', 'img').attr('aria-label', 'Last ' + values.length + ' ratings: ' + values.map(fmt0).join(', '));
    if (values.length < 2) return svg.node();
    const x = d3.scaleLinear().domain([0, values.length - 1]).range([3, w - 3]);
    const y = d3.scaleLinear().domain([0, 100]).range([h - 3, 3]);
    svg.append('line').attr('x1', 0).attr('x2', w).attr('y1', y(50)).attr('y2', y(50)).style('stroke', 'var(--cds-chart-reference)').style('stroke-dasharray', '2 2');
    svg.append('path').datum(values).attr('d', d3.line().x((v, i) => x(i)).y((v) => y(v)))
      .style('fill', 'none').style('stroke', dash.colors[0]).style('stroke-width', 1.5);
    svg.append('circle').attr('cx', x(values.length - 1)).attr('cy', y(values[values.length - 1])).attr('r', 2.5).style('fill', dash.colors[0]);
    return svg.node();
  }

  dash.draw('hotRows', (tb) => {
    tb.replaceChildren();
    const r = dash.data('rolling');
    const league = !team();
    const players = teamPlayers().filter((p) => p.gp >= (league ? Math.max(6, leagueMinGames()) : 6));
    if (!players.length) return;
    const recent = r.status === 'ok' && r.data ? groupOf(r.data, 'teamPlayer', (x) => x.team + ',' + x.player_id) : new Map();
    const sorted = d3.sort(players, (p) => -p.delta);
    const n = league ? 10 : 5;
    const up = sorted.filter((p) => p.delta > 0).slice(0, n);
    const down = sorted.filter((p) => p.delta < 0).slice(-n).reverse();
    const cur = currentPlayer();
    for (const [label, list] of [['Trending up', up], ['Trending down', down]]) {
      if (!list.length) continue;
      const gr = document.createElement('tr'); gr.className = 'grp';
      const gtd = document.createElement('td'); gtd.colSpan = 7; gtd.textContent = label; gr.appendChild(gtd); tb.appendChild(gr);
      for (const p of list) {
        const tr = document.createElement('tr');
        tr.dataset.key = p.team + ',' + p.player_id;
        if (cur && cur.player_id === p.player_id) tr.className = 'on';   // read-only list: players open from the Players table
        const td = (txt, cls) => { const c = document.createElement('td'); if (cls) c.className = cls; c.textContent = txt; tr.appendChild(c); return c; };
        td(league ? p.name + ' (' + p.team + ')' : p.name, 'l'); td(p.pos, 'l'); td(String(p.gp)); td(fmt0(p.avg));
        const l5 = document.createElement('td'); l5.appendChild(chip(p.last5, fmt0(p.last5))); tr.appendChild(l5);
        td(sign(p.delta), p.delta > 0 ? 'pos' : 'neg');
        const games = (recent.get(p.team + ',' + p.player_id) || []).slice().sort((a, b) => (a.date < b.date ? -1 : 1)).slice(-10).map((g) => g.rating);
        const sp = document.createElement('td'); sp.className = 'l'; sp.appendChild(sparkline(games)); tr.appendChild(sp);
        tb.appendChild(tr);
      }
    }
  });

  // ---------------------------------------------------------------- player picker
  dash.draw('playerGrid', (el) => {
    const players = teamPlayers();
    el.replaceChildren();
    if (!team()) {
      const p = document.createElement('p'); p.className = 'hr-sub';
      p.textContent = 'Click a player in Season averages or Who\'s trending to chart them, or pick a team above for its full roster.';
      el.appendChild(p); return;
    }
    if (!players.length) { el.textContent = '—'; return; }
    const cur = currentPlayer();
    for (const [grp, label] of [['F', 'Forwards'], ['D', 'Defense'], ['G', 'Goalies']]) {
      const list = d3.sort(players.filter((p) => p.group === grp), (p) => -(p.rating ?? p.avg));
      if (!list.length) continue;
      const box = document.createElement('div');
      const h = document.createElement('h4'); h.textContent = label;
      const grid = document.createElement('div'); grid.className = 'hr-pgrid';
      for (const p of list) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'hr-player';
        b.setAttribute('aria-pressed', String(!!cur && cur.player_id === p.player_id));
        b.setAttribute('aria-label', p.name + ', ' + p.pos + ', rating ' + fmt0(p.rating ?? p.avg) + ' after ' + p.gp + ' games');
        const n = document.createElement('span'); n.className = 'pn'; n.textContent = p.name;
        const pp = document.createElement('span'); pp.className = 'pp'; pp.textContent = p.pos + ' · ' + p.gp; n.appendChild(pp);
        b.append(n, rchip(p.rating ?? p.avg));
        b.addEventListener('click', () => {
          state.player = state.player === p.player_id ? null : p.player_id;   // click again to clear
          ['playerGrid', 'playerText', 'playerChart', 'hotRows'].forEach((x) => dash.draw(x));
        });
        grid.appendChild(b);
      }
      box.append(h, grid); el.appendChild(box);
    }
  });

  // ---------------------------------------------------------------- lines
  const mmss = (sec) => Math.floor(sec / 60) + ':' + String(Math.round(sec % 60)).padStart(2, '0');
  dash.calc('lineSeason', {
    title: 'Line combinations over the season',
    description: 'Each forward line and defense pair, summed over the games it was used: games, 5-on-5 minutes together, shot attempts and goals for and against while together, and its average line rating.',
    inputs: ['lines'],
    fn: (lines) => {
      const out = [];
      for (const rows of d3.group(lines, (r) => r.team + ',' + r.player_ids).values()) {
        const r0 = rows[0];
        const cf = d3.sum(rows, (r) => +r.CF), ca = d3.sum(rows, (r) => +r.CA);
        const rated = rows.filter((r) => r.unit_rating !== '' && r.unit_rating != null);
        out.push({
          team: r0.team, player_ids: r0.player_ids, names: r0.names, positions: r0.positions, kind: r0.kind,
          games: rows.length, toi_min: Math.round(d3.sum(rows, (r) => +r.toi_5v5) / 6) / 10,
          CF: cf, CA: ca, cf_pct: cf + ca ? Math.round(cf / (cf + ca) * 1000) / 10 : null,
          GF: d3.sum(rows, (r) => +r.GF), GA: d3.sum(rows, (r) => +r.GA),
          avg_rating: rated.length ? Math.round(d3.mean(rated, (r) => +r.unit_rating) * 100) / 100 : null,
        });
      }
      return out;
    },
  });

  dash.draw('lineRows', (tb) => {
    const s = dash.data('lineSeason');
    tb.replaceChildren();
    if (s.status !== 'ok' || !s.data) return;
    const league = !team();
    const mine = league ? s.data.filter((r) => r.games >= 4 && r.avg_rating != null && inScope(r.team)) : groupOf(s.data, 'team', (r) => r.team).get(team()) || [];
    for (const [kind, label, n] of [['F', 'Forward lines', league ? 10 : 8], ['D', 'Defense pairs', league ? 6 : 5]]) {
      const list = d3.sort(mine.filter((r) => r.kind === kind), (r) => (league ? -r.avg_rating : -r.toi_min)).slice(0, n);
      if (!list.length) continue;
      const gr = document.createElement('tr'); gr.className = 'grp';
      const g = document.createElement('td'); g.colSpan = 9; g.textContent = label + (league ? ', best rated in the league (4+ games together)' : ', most used first'); gr.appendChild(g);
      tb.appendChild(gr);
      for (const r of list) {
        const tr = document.createElement('tr');
        tr.dataset.key = r.team + ',' + r.player_ids;
        const td = (txt, cls) => { const c = document.createElement('td'); if (cls) c.className = cls; c.textContent = txt; tr.appendChild(c); return c; };
        td(league ? r.team + ' · ' + r.names : r.names, 'l'); td(String(r.games)); td(String(r.toi_min)); td(String(r.CF)); td(String(r.CA));
        td(r.cf_pct == null ? '—' : String(r.cf_pct), r.cf_pct == null ? '' : (r.cf_pct >= 50 ? 'pos' : 'neg'));
        td(String(r.GF)); td(String(r.GA));
        const c = document.createElement('td'); c.appendChild(r.avg_rating == null ? document.createTextNode('—') : chip(r.avg_rating, fmt0(r.avg_rating))); tr.appendChild(c);
        tb.appendChild(tr);
      }
    }
  });

  dash.draw('gameLines', (el) => {
    const l = dash.data('lines'), rt = dash.data('ratings');
    el.replaceChildren();
    if (l.status === 'error') { el.textContent = 'Failed to load'; return; }
    const g = currentGame();
    if (l.status !== 'ok' || rt.status !== 'ok' || !g) { el.textContent = '—'; return; }
    const units = d3.sort((groupOf(l.data, 'game', (u) => u.game_id).get(g.id) || []).filter((u) => u.team === team()), (u) => (u.kind === 'F' ? 0 : 1) * 10 + +u.unit.slice(1));
    if (!units.length) { el.textContent = 'No shift data for this game, so lines could not be worked out.'; return; }
    const byId = new Map((groupOf(rt.data, 'game', (r) => r.game_id).get(g.id) || []).map((r) => [r.player_id, r]));
    let lastKind = null;
    const unitRow = (label, members, stats, unitMark) => {
      const row = document.createElement('div'); row.className = 'hr-unit';
      const ul = document.createElement('div'); ul.className = 'ul'; ul.textContent = label;
      const um = document.createElement('div'); um.className = 'um';
      for (const r of members) {
        const pm = document.createElement('span'); pm.className = 'pm';
        const c = chip(+r.rating); c.dataset.source = 'ratings'; c.dataset.field = 'rating'; c.dataset.where = 'game_id=' + r.game_id + '&player_id=' + r.player_id;
        pm.append(r.name + ' ', c); um.appendChild(pm);
      }
      row.append(ul, um);
      if (stats) { const us = document.createElement('div'); us.className = 'us'; us.append(...stats); if (unitMark) us.append(' · line rating ', unitMark); row.appendChild(us); }
      el.appendChild(row);
    };
    for (const u of units) {
      if (lastKind && lastKind !== u.kind) { const gap = document.createElement('div'); gap.className = 'hr-unit-gap'; el.appendChild(gap); }
      lastKind = u.kind;
      const members = u.player_ids.split('|').map((id) => byId.get(id)).filter(Boolean);
      const W = 'game_id=' + u.game_id + '&team=' + encodeURIComponent(u.team) + '&unit=' + u.unit;
      const m = (field, text) => mark('span', 'lines', field, W, text);
      unitRow((u.kind === 'F' ? 'Line ' : 'Pair ') + u.unit.slice(1), members,
        ['5v5 together ' + mmss(+u.toi_5v5) + ' · shot attempts ', m('CF', u.CF), '–', m('CA', u.CA), ' · goals ', m('GF', u.GF), '–', m('GA', u.GA)],
        u.unit_rating === '' ? null : m('unit_rating', u.unit_rating));
    }
    const goalies = [...byId.values()].filter((r) => r.team === team() && r.pos === 'G');
    if (goalies.length) {
      const gap = document.createElement('div'); gap.className = 'hr-unit-gap'; el.appendChild(gap);
      unitRow('Goal', goalies, null, null);
    }
  });

  // ---------------------------------------------------------------- latest games (spoiler-free)
  const reveal = { all: false, ids: new Set(), day: null };
  const timeFmt = d3.timeFormat('%-I:%M %p');
  const dayFmt = d3.utcFormat('%a, %b %-d');
  function gameDays() {
    const g = dash.data('games');
    if (g.status !== 'ok') return [];
    return d3.sort(d3.groups(g.data, (r) => r.date), (x) => x[0]).reverse();
  }
  function setRevealButtons() {
    document.querySelectorAll('#hr-reveal-all').forEach((b) => { b.hidden = reveal.all; });
    document.querySelectorAll('#hr-hide-all').forEach((b) => { b.hidden = !reveal.all; });
  }
  document.querySelectorAll('#hr-reveal-all').forEach((b) => b.addEventListener('click', () => { reveal.all = true; setRevealButtons(); dash.draw('latestGames'); }));
  document.querySelectorAll('#hr-hide-all').forEach((b) => b.addEventListener('click', () => { reveal.all = false; reveal.ids.clear(); setRevealButtons(); dash.draw('latestGames'); }));

  dash.draw('dayPick', (sel) => {
    const days = gameDays();
    sel.replaceChildren(...days.map(([d, rows]) => new Option(dayFmt(parseDate(d)) + ' · ' + rows.length + (rows.length === 1 ? ' game' : ' games'), d)));
    if (!reveal.day && days.length) reveal.day = days[0][0];
    if (reveal.day) sel.value = reveal.day;
    sel.onchange = () => { reveal.day = sel.value; dash.draw('latestGames'); };
  });

  function openTeamStats(code) {
    dash.setParams({ team: code, group: '' });
    syncTeamSections();
    showTab('stats');
    showView('team');
    const s = document.getElementById('stats');
    if (s) s.scrollIntoView({ behavior: reduceMotion() ? 'auto' : 'smooth', block: 'start' });
  }

  dash.draw('latestGames', (el) => {
    const g = dash.data('games');
    const dk = darkTheme(el);
    if (g.status === 'ok' && unchanged(el, [g.data, dash.data('standings').data, logoSet(dk), dk, reveal.day, reveal.all, [...reveal.ids].join()])) return;
    el.replaceChildren();
    if (g.status === 'error') { el.textContent = 'Failed to load'; return; }
    const days = gameDays();
    if (g.status !== 'ok' || !days.length) { el.textContent = '—'; return; }
    const day = days.find(([d]) => d === reveal.day) || days[0];
    const st = dash.data('standings');
    const names = new Map(st.status === 'ok' ? st.data.map((t) => [t.team, t.name]) : []);
    const dark = darkTheme(el);
    for (const r of d3.sort(day[1], (x) => x.start_utc, (x) => x.game_id)) {
      const shown = reveal.all || reveal.ids.has(r.game_id);
      const W = 'game_id=' + r.game_id;
      const awayName = names.get(r.away) || r.away, homeName = names.get(r.home) || r.home;
      const card = document.createElement('article');
      card.className = 'game' + (shown ? ' is-shown' : '');
      card.setAttribute('aria-label', awayName + ' at ' + homeName);

      const top = document.createElement('header'); top.className = 'game-top';
      const start = r.start_utc ? new Date(r.start_utc) : null;
      const time = document.createElement('span'); time.className = 'game-time';
      time.textContent = start && !isNaN(start) ? timeFmt(start) : '';
      const where = document.createElement('span'); where.className = 'game-venue'; where.textContent = r.venue || '';
      const state = document.createElement('span'); state.className = 'game-state';
      state.textContent = shown ? (r.ended === 'REG' ? 'Final' : 'Final/' + r.ended) : 'Final';
      top.append(time, where, state);
      card.appendChild(top);

      for (const [code, field, side] of [[r.away, 'away_score', 'Away'], [r.home, 'home_score', 'Home']]) {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'game-team' + (shown ? (code === r.winner ? ' win' : ' lose') : '');
        row.setAttribute('aria-label', 'Open ' + (names.get(code) || code) + ' stats (shows results)');
        row.title = 'Open team stats (shows results)';
        row.addEventListener('click', () => openTeamStats(code));
        const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = names.get(code) || code;
        const tag = document.createElement('span'); tag.className = 'side'; tag.textContent = side;
        const sc = shown ? mark('span', 'games', field, W, r[field]) : document.createElement('span');
        sc.className = 'sc' + (shown ? '' : ' is-hidden');
        if (!shown) { sc.textContent = '–'; sc.setAttribute('aria-label', 'score hidden'); }
        row.append(logo(code, dark), nm, tag, sc);
        card.appendChild(row);
      }

      if (shown) {
        const res = document.createElement('div'); res.className = 'game-notes';
        if (r.upset === 'True') {
          const b = document.createElement('span'); b.className = 'hr-badge'; b.textContent = 'Upset';
          const up = document.createElement('div');
          up.append(b, ' ' + r.winner + ' had a ', mark('span', 'games', 'winner_pregame_pct', W, r.winner_pregame_pct), '% chance');
          res.appendChild(up);
        }
        const stars = document.createElement('div');
        stars.append('Stars: ' + r.winner_star + ' ', chip(+r.winner_star_rating), '  ' + r.loser_star + ' ', chip(+r.loser_star_rating));
        res.appendChild(stars);
        card.appendChild(res);
      }

      const acts = document.createElement('div'); acts.className = 'game-acts';
      const recap = safeUrl(r.recap_video_url), cond = safeUrl(r.condensed_video_url), yt = safeUrl(r.youtube_url);
      const ytExact = r.youtube_exact === 'True';
      const btn = (label, url, cls, title) => { const x = link(label, url); x.className = cls; x.title = title; acts.appendChild(x); };
      // Same three buttons on every game. Highlights opens the NHL's YouTube video when it has been matched,
      // otherwise a YouTube search for its title (whose other results may show the score).
      if (yt) btn('▶ Highlights', yt, 'btn btn-primary', ytExact ? 'The NHL\'s highlights on YouTube (title names only the teams)'
        : 'Searches YouTube for the NHL\'s highlights of this game. Other results may show the score.');
      if (recap) btn(yt ? 'NHL recap' : '▶ NHL recap', recap, yt ? 'btn' : 'btn btn-primary', 'About 5 minutes, opens the NHL video player');
      if (cond) btn('Condensed', cond, 'btn', 'About 10 minutes, opens the NHL video player');
      if (!recap && !cond && !yt) { const n = document.createElement('span'); n.className = 'game-novid'; n.textContent = 'Video not posted yet'; acts.appendChild(n); }
      const rv = document.createElement('button'); rv.type = 'button'; rv.className = 'btn btn-ghost';
      rv.textContent = shown ? 'Hide score' : 'Reveal score';
      rv.setAttribute('aria-label', (shown ? 'Hide' : 'Reveal') + ' the score of ' + awayName + ' at ' + homeName);
      rv.addEventListener('click', () => {
        if (shown) { reveal.ids.delete(r.game_id); if (reveal.all) { reveal.all = false; day[1].forEach((x) => { if (x.game_id !== r.game_id) reveal.ids.add(x.game_id); }); setRevealButtons(); } }
        else reveal.ids.add(r.game_id);
        dash.draw('latestGames');
      });
      acts.appendChild(rv);
      card.appendChild(acts);
      el.appendChild(card);
    }
  });

  // ---------------------------------------------------------------- up next (the next game day)
  const longDay = d3.utcFormat('%A, %B %-d');
  function upcoming() {
    const u = dash.data('upcoming');
    return u.status === 'ok' && u.data ? u.data : null;
  }
  dash.draw('upNextTitle', (el) => {
    const rows = upcoming();
    const d = rows && rows[0] && parseDate(rows[0].date);
    el.textContent = d ? 'Up next · ' + longDay(d) : 'Up next';
  });
  dash.draw('upNext', (el) => {
    const u = dash.data('upcoming');
    const dk = darkTheme(el);
    const st = dash.data('standings');
    if (u.status === 'ok' && unchanged(el, [u.data, st.data, logoSet(dk), dk])) return;
    el.replaceChildren();
    if (u.status === 'error') { el.textContent = 'Failed to load'; return; }
    if (u.status !== 'ok') { el.textContent = '—'; return; }
    if (!u.data.length) {
      const p = document.createElement('p'); p.className = 'hr-sub';
      p.textContent = 'No games scheduled in the next few days.';
      el.appendChild(p); return;
    }
    const byTeam = new Map(st.status === 'ok' ? st.data.map((t) => [t.team, t]) : []);
    for (const g of u.data) {
      const card = document.createElement('article'); card.className = 'game game-next';
      const away = byTeam.get(g.away), home = byTeam.get(g.home);
      card.setAttribute('aria-label', (away ? away.name : g.away) + ' at ' + (home ? home.name : g.home));
      const top = document.createElement('header'); top.className = 'game-top';
      const start = g.start_utc ? new Date(g.start_utc) : null;
      const time = document.createElement('span'); time.className = 'game-time'; time.textContent = start && !isNaN(start) ? timeFmt(start) : 'TBD';
      const where = document.createElement('span'); where.className = 'game-venue'; where.textContent = g.venue || '';
      const tv = document.createElement('span'); tv.className = 'game-state'; tv.textContent = g.tv_national || '';
      top.append(time, where, tv);
      card.appendChild(top);
      for (const [code, side, pctField] of [[g.away, 'Away', 'away_win_pct'], [g.home, 'Home', 'home_win_pct']]) {
        const t = byTeam.get(code);
        const row = document.createElement('button'); row.type = 'button'; row.className = 'game-team';
        row.setAttribute('aria-label', 'Open ' + (t ? t.name : code) + ' stats');
        row.addEventListener('click', () => openTeamStats(code));
        const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = t ? t.name : code;
        const rec = document.createElement('span'); rec.className = 'side'; rec.textContent = t ? t.w + '-' + t.l + '-' + t.otl : side;
        const pct = document.createElement('span'); pct.className = 'sc pct';
        pct.textContent = g[pctField] + '%';
        row.append(logo(code, dk), nm, rec, pct);
        card.appendChild(row);
      }
      const bar = document.createElement('div'); bar.className = 'odds';
      bar.setAttribute('role', 'img');
      bar.setAttribute('aria-label', g.away + ' ' + g.away_win_pct + '% to win, ' + g.home + ' ' + g.home_win_pct + '%');
      const ba = document.createElement('i'); ba.style.width = g.away_win_pct + '%';
      const bh = document.createElement('i'); bh.style.width = g.home_win_pct + '%';
      if (+g.away_win_pct >= +g.home_win_pct) ba.className = 'fav'; else bh.className = 'fav';
      bar.append(ba, bh);
      card.appendChild(bar);
      const notes = document.createElement('div'); notes.className = 'game-notes';
      const watch = document.createElement('div');
      watch.append('Players to watch: ');
      for (const [i, [n, v]] of [[g.away_star, g.away_star_avg], [g.home_star, g.home_star_avg]].entries()) {
        if (!n) continue;
        if (i && watch.childNodes.length > 1) watch.append('  ');
        watch.append(n + ' ', chip(+v, fmt0(+v)));
      }
      notes.appendChild(watch);
      card.appendChild(notes);
      const acts = document.createElement('div'); acts.className = 'game-acts';
      const gc = safeUrl(g.gamecenter_url);
      if (gc) { const x = link('Preview on NHL.com', gc); x.className = 'btn'; acts.appendChild(x); }
      card.appendChild(acts);
      el.appendChild(card);
    }
  });

  // ---------------------------------------------------------------- team bar + overview
  // Average skater rating of a group ('All teams', a conference or a division), as a small coloured number.
  function avgBadge(name) {
    const d = dash.data('groupAvg');
    const r = d.status === 'ok' && d.data ? d.data.find((x) => x.name === name) : null;
    if (!r || r.avg_rating == null) return null;
    const b = document.createElement('span'); b.className = 'scope-avg'; b.textContent = fmt0(r.avg_rating);
    b.style.background = hrColor(r.avg_rating);
    b.title = 'Average skater rating ' + fmt1(r.avg_rating) + ' · average game score ' + fmt1(r.avg_game);
    return b;
  }
  // The scope bar: whole league, a conference, or (below) a division or a team. Click the picked one again to clear it.
  dash.draw('teamBar', (el) => {
    const rows = standings();
    el.replaceChildren();
    const chips = document.createElement('div'); chips.className = 'scope-chips';
    const chip_ = (label, on, onClick, title) => {
      const b = document.createElement('button'); b.type = 'button'; b.className = 'scope-chip'; b.textContent = label;
      b.setAttribute('aria-pressed', String(on)); if (title) b.title = title;
      const avg = avgBadge(label); if (avg) b.append(avg);
      b.addEventListener('click', onClick); chips.appendChild(b); return b;
    };
    chip_('All teams', !team() && !group(), () => pickGroup(''));
    for (const c of ['Eastern', 'Western']) chip_(c, !team() && group() === c, () => pickGroup(c), c + ' Conference');
    const now = document.createElement('p'); now.className = 'scope-now';
    const b_ = (txt) => { const x = document.createElement('b'); x.textContent = txt; return x; };
    const t = rows && rows.find((r) => r.team === team());
    if (t) now.append('Showing ', b_(t.name), ' · click the logo again for all teams');
    else if (group()) now.append('Showing ', b_(scopeName()), ' · click it again for all teams');
    else now.append('Showing ', b_('all 32 teams'), ' · pick a team, conference or division');
    el.append(chips, now);
  });

  const ordinalOf = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)] || 'th');
  dash.draw('teamHero', (el) => {
    const rows = standings();
    const t = rows && rows.find((r) => r.team === team());
    const s = summary();
    const f = dash.data('teamForm');
    const form = f.status === 'ok' && f.data ? f.data.find((r) => r.team === team()) : null;
    el.replaceChildren();
    if (!t) { el.textContent = '—'; return; }
    const W = 'team=' + encodeURIComponent(t.team);
    const head = document.createElement('div'); head.className = 'th-head';
    const big = logo(t.team, darkTheme(el)); big.className = 'th-logo';
    const titles = document.createElement('div');
    const h = document.createElement('h2'); h.textContent = t.name;
    const sub = document.createElement('p'); sub.className = 'hr-sub';
    sub.textContent = t.division + ' Division · ' + t.conference + ' Conference';
    titles.append(h, sub); head.append(big, titles);

    const tiles = document.createElement('div'); tiles.className = 'th-tiles';
    const tile = (label, value, note, cls) => {
      const d = document.createElement('div'); d.className = 'th-tile' + (cls ? ' ' + cls : '');
      const l = document.createElement('span'); l.className = 'th-label'; l.textContent = label;
      const v = document.createElement('span'); v.className = 'th-value'; v.append(...[].concat(value));
      d.append(l, v);
      if (note) { const n = document.createElement('span'); n.className = 'th-note'; n.append(...[].concat(note)); d.appendChild(n); }
      tiles.appendChild(d);
    };
    tile('Record', [mark('span', 'standings', 'w', W, t.w), '-', mark('span', 'standings', 'l', W, t.l), '-', mark('span', 'standings', 'otl', W, t.otl)],
      [mark('span', 'standings', 'pts', W, t.pts), ' points · ' + t.streak + ' streak']);
    tile('Standing', ordinalOf(+t.division_rank) + ' ' + t.division, ordinalOf(+t.conference_rank) + ' in the ' + t.conference + ' · ' + ordinalOf(+t.league_rank) + ' overall');
    if (form) {
      const d = form.last5 - form.first5;
      tile('Team form', [mark('span', 'teamForm', 'last5', W, fmt0(form.last5))],
        ['last 5 games · ', (Math.abs(d) < 1.5 ? 'steady' : (d > 0 ? '▲ ' : '▼ ') + fmt1(Math.abs(d))) + ' vs first 5'],
        Math.abs(d) < 1.5 ? '' : (d > 0 ? 'is-up' : 'is-down'));
    }
    if (s) tile('Top player', s.leader, ['averaging ', mark('b', 'summary', 'leader_avg', W, fmt0(s.leader_avg)), ' over ' + s.games + ' games']);
    el.append(head, tiles);
    if (s) {
      const last = document.createElement('p'); last.className = 'th-last';
      last.append('Latest game: ' + gameLabel(s) + ' · best was ' + s.last_best + ' ', chip(s.last_best_rating));
      el.appendChild(last);
    }
  });

  // ---------------------------------------------------------------- tabs
  function showTab(name) {
    for (const id of ['latest', 'stats']) {
      const p = document.getElementById(id);
      if (p) p.hidden = id !== name;
    }
    document.querySelectorAll('.hr-tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === name)));
    dash.setLink(name);
  }
  document.querySelectorAll('.hr-tab').forEach((t) => t.addEventListener('click', () => showTab(t.dataset.tab)));
  window.addEventListener('hashchange', () => { if (location.hash === '#stats' || location.hash === '#latest') showTab(location.hash.slice(1)); });
  syncTeamSections();
  if (location.hash === '#stats') showTab('stats');

  // ---------------------------------------------------------------- teams, logos, standings
  let themeCache = null;
  function darkTheme(el) {
    if (themeCache && performance.now() - themeCache.at < 1500) return themeCache.dark;
    themeCache = { at: performance.now(), dark: readTheme(el) };
    return themeCache.dark;
  }
  function readTheme(el) {
    const probe = document.createElement('span');
    probe.style.color = 'var(--color-bg)'; probe.hidden = true;
    el.appendChild(probe);
    const c = getComputedStyle(probe).color; probe.remove();
    const n = (c.match(/[\d.]+/g) || []).map(Number);
    if (/^okl/.test(c)) return (n[0] > 1 ? n[0] / 100 : n[0]) < 0.5;
    return n.length >= 3 ? (0.2126 * n[0] + 0.7152 * n[1] + 0.0722 * n[2]) / 255 < 0.5 : false;
  }
  function logoSet(dark) {
    const d = dash.data(dark ? 'logosDark' : 'logosLight');
    return d.status === 'ok' && d.data && typeof d.data === 'object' && !Array.isArray(d.data) ? d.data : null;
  }
  function logo(abbr, dark) {
    const src = (logoSet(dark) || {})[abbr];
    const img = document.createElement('img');
    img.alt = ''; img.decoding = 'async';
    if (typeof src === 'string' && src.startsWith('data:image/svg+xml,')) img.src = src;
    return img;
  }
  function standings() {
    const s = dash.data('standings');
    return s.status === 'ok' ? s.data : null;
  }
  const redrawTeam = () => { themeCache = null; ['teamGrid', 'standingsRows', 'teamTitle', 'latestGames'].forEach((n) => dash.draw(n)); };
  try { matchMedia('(prefers-color-scheme: dark)').addEventListener('change', redrawTeam); } catch (e) { /* older browsers */ }

  const DIV_ORDER = ['Atlantic', 'Metropolitan', 'Central', 'Pacific'];
  function markScope(el) {
    el.querySelectorAll('.hr-logo').forEach((b) => {
      b.setAttribute('aria-pressed', String(b.dataset.team === team()));
      b.classList.toggle('out', !inScope(b.dataset.team));
    });
    el.querySelectorAll('.scope-div').forEach((b) => b.setAttribute('aria-pressed', String(!team() && group() === b.dataset.group)));
  }
  dash.draw('teamGrid', (el) => {
    const s = dash.data('standings');
    const rows = standings();
    const dark = darkTheme(el);
    if (rows && unchanged(el, [rows, logoSet(dark), dark, dash.data('groupAvg').data])) { markScope(el); return; }
    el.replaceChildren();
    if (s.status === 'error') { el.textContent = 'Failed to load'; return; }
    if (!rows) { el.textContent = '—'; return; }
    const order = (d) => { const i = DIV_ORDER.indexOf(d); return i < 0 ? 99 : i; };
    for (const [div, divRows] of d3.sort(d3.groups(rows, (r) => r.division), (g) => order(g[0]))) {
      const box = document.createElement('div'); box.className = 'scope-group';
      const lab = document.createElement('button'); lab.type = 'button'; lab.className = 'scope-chip scope-div'; lab.dataset.group = div;
      const full = document.createElement('span'); full.className = 'full'; full.textContent = div;
      const short = document.createElement('span'); short.className = 'short'; short.textContent = div === 'Metropolitan' ? 'Metro' : div;
      lab.append(full, short); lab.title = div + ' Division';
      const avg = avgBadge(div); if (avg) lab.append(avg);
      lab.addEventListener('click', () => pickGroup(div));
      box.appendChild(lab);
      for (const t of d3.sort(divRows, (r) => r.name)) {
        const b = document.createElement('button');
        b.type = 'button'; b.className = 'hr-logo'; b.title = t.name; b.dataset.team = t.team;
        b.setAttribute('aria-label', t.name);
        b.append(logo(t.team, dark));
        b.addEventListener('click', () => pickTeam(t.team, 'strip'));
        box.appendChild(b);
      }
      el.appendChild(box);
    }
    markScope(el);
  });

  dash.draw('teamTitle', (el) => {
    const rows = standings();
    const t = rows && rows.find((r) => r.team === team());
    el.replaceChildren();
    if (!t) return;
    const h = document.createElement('h2'); h.textContent = t.name;
    el.append(logo(t.team, darkTheme(el)), h);
  });

  const ordinal = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : (n % 10 < 4 ? n % 10 : 0)] || 'th');
  dash.draw('teamRecord', (el) => {
    const rows = standings();
    const t = rows && rows.find((r) => r.team === team());
    if (!t) { el.textContent = '—'; return; }
    const W = 'team=' + encodeURIComponent(t.team);
    el.replaceChildren(
      t.name + ' are ', mark('b', 'standings', 'w', W, t.w), '-', mark('b', 'standings', 'l', W, t.l), '-', mark('b', 'standings', 'otl', W, t.otl),
      ' with ', mark('b', 'standings', 'pts', W, t.pts), ' points: ',
      ordinal(+t.division_rank) + ' in the ' + t.division + ' Division and ' + ordinal(+t.league_rank) + ' in the league.');
  });

  function showStandings(open) {
    const sec = document.getElementById('standings');
    if (sec) sec.hidden = !open;
    document.querySelectorAll('#hr-show-stand').forEach((b) => { b.hidden = open; b.setAttribute('aria-expanded', 'false'); });
    document.querySelectorAll('#hr-hide-stand').forEach((b) => b.setAttribute('aria-expanded', String(open)));
  }
  document.querySelectorAll('#hr-show-stand').forEach((b) => b.addEventListener('click', () => {
    showStandings(true);
    const sec = document.getElementById('standings');
    if (sec) sec.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }));
  document.querySelectorAll('#hr-hide-stand').forEach((b) => b.addEventListener('click', () => showStandings(false)));
  function pickGroup(g) {
    const clear = !g || (!team() && group() === g);      // clicking the picked conference/division again clears it
    dash.setParams({ team: '', group: clear ? '' : g });
    syncTeamSections();
  }
  function pickTeam(code, from) {
    if (code === team()) {                       // clicking the selected team again goes back to all teams
      dash.setParams({ team: '', group: '' });
      syncTeamSections();
      return;
    }
    dash.setParams({ team: code, group: '' });
    syncTeamSections();
    if (from === 'strip') return;                // the strip stays on screen: keep the reader where they are
    showView('team');
    const s = document.getElementById('stats');
    if (s) s.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
  }

  const view = { by: 'division' };
  function setView(by) {
    view.by = by;
    document.querySelectorAll('.hr-tog').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.view === by)));
    dash.draw('standingsRows'); dash.draw('rankHead');
  }
  document.querySelectorAll('.hr-tog').forEach((b) => b.addEventListener('click', () => setView(b.dataset.view)));

  dash.draw('rankHead', (th) => {
    th.textContent = view.by === 'conference' ? 'Conf' : '#';
  });

  function standingsBlocks(rows) {
    // [{label, sub?, rows, cut?, rank}]: cut = rows above the playoff line
    const byConf = d3.sort(d3.groups(rows, (r) => r.conference), (g) => g[0]);
    if (view.by === 'league') return [{ rows: d3.sort(rows, (r) => +r.league_rank), rank: (r, i) => i + 1 }];
    if (view.by === 'division') {
      return d3.sort(d3.groups(rows, (r) => r.division), (g) => g[0]).map(([div, rs]) => ({
        label: div + ' Division', rows: d3.sort(rs, (r) => +r.division_rank), cut: 3, rank: (r) => +r.division_rank }));
    }
    const out = [];
    for (const [conf, rs] of byConf) {
      const divs = d3.sort(d3.groups(rs, (r) => r.division), (g) => g[0]);
      divs.forEach(([div, drs], i) => out.push({
        label: i === 0 ? conf + ' Conference' : null, sub: div + ' · top 3',
        rows: d3.sort(drs.filter((r) => +r.division_rank <= 3), (r) => +r.division_rank), rank: (r) => +r.conference_rank }));
      out.push({ sub: 'Wild card', rows: d3.sort(rs.filter((r) => +r.division_rank > 3), (r) => +r.wildcard_rank || +r.conference_rank), cut: 2, rank: (r) => +r.conference_rank });
    }
    return out;
  }

  dash.draw('standingsRows', (tb) => {
    const rows = standings();
    const dark = darkTheme(tb);
    if (rows && unchanged(tb, [rows, logoSet(dark), dark, view.by, group()])) {
      tb.querySelectorAll('tr[data-key]').forEach((tr) => tr.classList.toggle('on', tr.dataset.key === team()));
      return;
    }
    tb.replaceChildren();
    if (!rows) return;
    const ncol = 16;
    const header = (cls, text) => {
      const gr = document.createElement('tr'); gr.className = cls;
      const td = document.createElement('td'); td.colSpan = ncol; td.textContent = text; gr.appendChild(td);
      tb.appendChild(gr);
    };
    const g = group();
    for (const block of standingsBlocks(g ? rows.filter((r) => r.division === g || r.conference === g) : rows)) {
      if (block.label) header('grp', block.label);
      if (block.sub) header('sub', block.sub);
      block.rows.forEach((t, i) => {
        const tr = document.createElement('tr');
        tr.dataset.key = t.team;
        tr.className = 'pick' + (t.team === team() ? ' on' : '') + (block.cut && i === block.cut - 1 && block.rows.length > block.cut ? ' cut' : '');
        tr.tabIndex = 0;
        tr.setAttribute('aria-label', 'Open ' + t.name + (block.cut ? (i < block.cut ? ', in a playoff spot' : ', outside the playoff spots') : ''));
        const cell = (txt, cls) => { const c = document.createElement('td'); if (cls) c.className = cls; c.textContent = txt; tr.appendChild(c); return c; };
        cell(String(block.rank(t, i)));
        const tm = document.createElement('td'); tm.className = 'tm';
        const wrap = document.createElement('span'); const nm = document.createElement('span'); nm.textContent = t.name;
        wrap.append(logo(t.team, dark), nm); tm.appendChild(wrap); tr.appendChild(tm);
        for (const f of ['gp', 'w', 'l', 'otl']) cell(t[f]);
        const pts = cell(t.pts); pts.style.fontWeight = 'var(--cds-font-weight-medium)';
        cell(d3.format('.3f')(+t.pts_pct)); cell(t.rw); cell(t.gf); cell(t.ga);
        cell((+t.diff > 0 ? '+' : '') + t.diff, +t.diff > 0 ? 'pos' : (+t.diff < 0 ? 'neg' : ''));
        cell(t.home); cell(t.road); cell(t.l10); cell(t.streak);
        const go = () => pickTeam(t.team);
        tr.addEventListener('click', go);
        tr.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); go(); } });
        tb.appendChild(tr);
      });
    }
  });

  dash.draw('standingsAsOf', (el) => {
    const rows = standings();
    const d = rows && rows[0] && parseDate(rows[0].as_of);
    el.textContent = d ? 'Standings as of ' + longDate(d) + '.' : '—';
  });

  // ---------------------------------------------------------------- upsets
  function upsetGames() {
    const g = dash.data('games');
    return g.status === 'ok' ? g.data.filter((r) => r.upset === 'True' && (team() || !group() || inScope(r.winner) || inScope(r.loser))).sort((a, b) => +a.winner_pregame_prob - +b.winner_pregame_prob) : [];
  }
  function storyGame() {
    syncTeam();
    const ups = upsetGames();
    if (state.upset) { const pick = ups.find((r) => r.game_id === state.upset); if (pick) return pick; }
    if (!team()) return ups[0] || null;
    return ups.find((r) => r.winner === team()) || ups.find((r) => r.loser === team()) || null;
  }

  dash.draw('upsetStory', (el) => {
    const gs = dash.data('games'), rs = dash.data('ratings'), go = dash.data('goals');
    el.replaceChildren();
    if ([gs, rs, go].some((d) => d.status === 'error')) { el.textContent = 'Failed to load'; return; }
    if ([gs, rs, go].some((d) => d.status !== 'ok')) { el.textContent = '—'; return; }
    const g = storyGame();
    if (!g) {
      const p = document.createElement('p');
      p.textContent = team() + ' have not been part of an upset this season. Pick one from the league list below.';
      el.appendChild(p); return;
    }
    const W = 'game_id=' + g.game_id;
    const winnerHome = g.winner === g.home;
    const winPts = winnerHome ? 'home_pregame_pts' : 'away_pregame_pts';
    const losePts = winnerHome ? 'away_pregame_pts' : 'home_pregame_pts';
    const d = parseDate(g.date);

    const meta = document.createElement('div'); meta.className = 'meta';
    meta.textContent = (d ? longDate(d) : g.date) + ' · ' + (g.winner === team() ? 'Upset win for ' + team() : g.loser === team() ? 'Upset loss for ' + team() : 'League upset');
    const h = document.createElement('h3');
    h.append(g.winner + ' ', mark('span', 'games', 'final', W, g.final), ' ' + g.loser);

    const p1 = document.createElement('p');
    p1.append(
      g.winner + ' went in with only a ', mark('b', 'games', 'winner_pregame_pct', W, g.winner_pregame_pct), '% chance of winning ',
      (winnerHome ? 'at home' : 'on the road') + '. Going into the game ' + g.winner + ' had a points percentage of ',
      mark('span', 'games', winPts, W, g[winPts]), ' against ' + g.loser + "'s ", mark('span', 'games', losePts, W, g[losePts]),
      ' (blended with last season early on).');

    const p2 = document.createElement('p');
    p2.append(
      g.winner_star + ' was the best player for ' + g.winner + ' with a rating of ', mark('b', 'games', 'winner_star_rating', W, g.winner_star_rating),
      '; ' + g.loser_star + ' led ' + g.loser + ' at ', mark('b', 'games', 'loser_star_rating', W, g.loser_star_rating), '.');

    const goals = groupOf(go.data, 'game', (x) => x.game_id).get(g.game_id) || [];
    const ol = document.createElement('ol');
    for (const x of goals) {
      const li = document.createElement('li');
      const per = x.period_type === 'OT' ? 'OT' : 'P' + x.period;
      li.append(per + ' ' + x.time + ' · ' + x.team + ' · ' + x.scorer + (x.assists ? ' (' + x.assists + ')' : '') + (x.strength !== 'EV' ? ' · ' + x.strength : '') + ' · ');
      const u = safeUrl(x.clip_url);
      if (u) li.appendChild(link('Watch goal', u)); else li.append('no clip');
      ol.appendChild(li);
    }
    const goalsHead = document.createElement('h4'); goalsHead.textContent = 'Goals and highlight clips';

    const cols = document.createElement('div'); cols.className = 'cols';
    for (const t of [g.winner, g.loser]) {
      const box = document.createElement('div');
      const hh = document.createElement('h4'); hh.textContent = 'Top rated · ' + t;
      const ul = document.createElement('ul');
      (groupOf(rs.data, 'game', (r) => r.game_id).get(g.game_id) || []).filter((r) => r.team === t).sort((a, b) => +b.rating - +a.rating).slice(0, 4).forEach((r) => {
        const li = document.createElement('li'); li.className = 'p';
        const n = document.createElement('span'); n.textContent = r.name + ' '; const tg = document.createElement('span'); tg.className = 'hr-tag'; tg.textContent = r.pos; n.appendChild(tg);
        const c = chip(+r.rating); c.dataset.source = 'ratings'; c.dataset.field = 'rating'; c.dataset.where = 'game_id=' + r.game_id + '&player_id=' + r.player_id;
        li.append(n, c); ul.appendChild(li);
      });
      box.append(hh, ul); cols.appendChild(box);
    }

    const foot = document.createElement('p');
    const gc = safeUrl(g.gamecenter_url);
    if (gc) foot.append(link('Watch the full recap on NHL.com GameCenter', gc));

    el.append(meta, h, p1, p2, cols, goalsHead, ol, foot);
  });

  dash.draw('upsetRows', (tb) => {
    tb.replaceChildren();
    const cur = storyGame();
    for (const g of upsetGames().slice(0, 12)) {
      const tr = document.createElement('tr');
      tr.dataset.key = g.game_id;
      if (cur && cur.game_id === g.game_id) tr.className = 'on';
      const d = parseDate(g.date);
      for (const [v, cls] of [[d ? dateFmt(d) : g.date, 'l'], [g.winner, 'l'], [g.final, 'l'], [g.loser, 'l'], [g.winner_pregame_pct, ''], [g.winner_star + ' (' + g.winner_star_rating + ')', 'l']]) {
        const td = document.createElement('td'); if (cls) td.className = cls; td.textContent = v; tr.appendChild(td);
      }
      const td = document.createElement('td'); td.className = 'l';
      const b = document.createElement('button'); b.type = 'button'; b.className = 'hr-btn'; b.textContent = 'Read';
      b.addEventListener('click', () => {
        state.upset = g.game_id;
        dash.draw('upsetStory'); dash.draw('upsetRows');
        const story = document.getElementById('upset-story');
        if (story) story.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' });
      });
      td.appendChild(b); tr.appendChild(td);
      tb.appendChild(tr);
    }
  });

  // ---------------------------------------------------------------- shots, momentum and win chance
  // data/shots/<TEAM>.json (game_flow.py): every game of the team with both teams' shots, the power-play and
  // empty-net stretches, and the home team's win chance every 30 seconds. Loaded only when a map or game is opened.
  const SHOT_RES = { G: 'Goal', S: 'Saved', M: 'Missed', B: 'Blocked' };
  const MISS_TXT = { wl: 'wide left', wr: 'wide right', hi: 'over the crossbar', hl: 'high and wide left', hr: 'high and wide right',
    pl: 'off the left post', pr: 'off the right post', cb: 'off the crossbar', sh: 'short of the net', fb: 'failed bank shot' };
  const TYPE_TXT = { wr: 'wrist shot', sn: 'snap shot', sl: 'slap shot', bk: 'backhand', tp: 'tip-in', df: 'deflection',
    wa: 'wrap-around', pk: 'poke', bt: 'batted', bl: 'between the legs', cr: 'cradle' };
  const STR_TXT = { EV: 'even strength', PP: 'power play', SH: 'shorthanded', EN: 'into an empty net', EA: 'extra attacker, goalie pulled' };
  const OPP_COLOR = 'var(--series-2)';
  const perName = (p) => (p <= 3 ? ['1st', '2nd', '3rd'][p - 1] : (p === 4 ? 'OT' : 'OT' + (p - 3)));
  const gameClock = (gt) => { const p = Math.floor(gt / 1200) + 1; return perName(p) + ' ' + mmss(gt - (p - 1) * 1200); };

  function flowFile(code) {
    if (!code) return { status: 'missing', data: null };
    return dash.data('shots:' + code);
  }
  function shotsOf(g) {
    if (!g._s) {
      g._s = g.shots.map((r) => ({ per: r[0], t: r[1], home: r[2] === 1, shooter: String(r[3]), x: r[4], y: r[5], res: r[6],
        miss: r[7], type: r[8], xg: r[9] < 0 ? null : r[9] / 1000, str: r[10], reb: !!(r[11] & 1), rush: !!(r[11] & 2),
        gt: (r[0] - 1) * 1200 + r[1] }));
    }
    return g._s;
  }
  const nameIndex = new WeakMap();
  function playerName(id) {
    const r = dash.data('ratings');
    if (r.status !== 'ok' || !r.data) return '';
    let m = nameIndex.get(r.data);
    if (!m) { m = new Map(r.data.map((x) => [x.player_id, x.name])); nameIndex.set(r.data, m); }
    return m.get(id) || '';
  }
  // The NHL's own clip of a goal, from nhl_goals.csv (matched on game, period, clock and team).
  function goalClip(gameId, s, teamCode) {
    const d = dash.data('goals');
    if (d.status !== 'ok' || !d.data) return null;
    const rows = groupOf(d.data, 'game', (r) => r.game_id).get(String(gameId)) || [];
    const hit = rows.find((r) => +r.period === s.per && r.time === String(Math.floor(s.t / 60)).padStart(2, '0') + ':' + String(s.t % 60).padStart(2, '0') && r.team === teamCode);
    return hit ? safeUrl(hit.clip_url) : null;
  }
  function shotLines(s, shooterTeam, gameLabelText) {
    const name = playerName(s.shooter) || 'Unknown shooter';
    const what = s.res === 'G' ? 'Goal' : s.res === 'S' ? 'Saved' : s.res === 'B' ? 'Blocked' : 'Missed' + (MISS_TXT[s.miss] ? ', ' + MISS_TXT[s.miss] : '');
    const dist = Math.round(Math.hypot(89 - s.x, s.y));
    const bits = [TYPE_TXT[s.type], s.res === 'B' ? 'blocked about ' + dist + ' ft out' : dist + ' ft out', STR_TXT[s.str] && s.str !== 'EV' ? STR_TXT[s.str] : null,
      s.reb ? 'rebound' : null, s.rush ? 'off the rush' : null].filter(Boolean);
    return [name + (shooterTeam ? ' · ' + shooterTeam : '') + ' · ' + what,
      (gameLabelText ? gameLabelText + ' · ' : '') + gameClock(s.gt),
      bits.join(' · '),
      s.xg != null ? 'Expected goal chance ' + Math.round(s.xg * 100) + '%' : 'Blocked shots have no xG'];
  }

  // A rink in feet: x runs −100…100 along the ice (nets at ±89), y −42.5…42.5 across it.
  // half: just the attacking end.
  function drawRink(svg, half) {
    // The NHL's y axis points up as seen on TV (for a team shooting right, +y is the shooter's left); SVG's points
    // down, so flip it. The half rink is then turned so the net is at the top, seen from the shooter's side.
    const g = svg.append('g').attr('class', 'rink').attr('transform', half ? 'rotate(-90) scale(1,-1)' : 'scale(1,-1)');
    const line = 'var(--rink-line)', red = 'var(--rink-red)', blue = 'var(--rink-blue)';
    g.append('rect').attr('x', -100).attr('y', -42.5).attr('width', 200).attr('height', 85).attr('rx', 28)
      .style('fill', 'var(--rink-ice)').style('stroke', line).style('stroke-width', 0.6);
    if (!half) g.append('line').attr('x1', 0).attr('x2', 0).attr('y1', -42.5).attr('y2', 42.5).style('stroke', red).style('stroke-width', 1);
    for (const side of half ? [1] : [1, -1]) {
      const s = g.append('g').attr('transform', side < 0 ? 'scale(-1,1)' : null);
      s.append('line').attr('x1', 25).attr('x2', 25).attr('y1', -42.5).attr('y2', 42.5).style('stroke', blue).style('stroke-width', 1);
      // the goal line stops at the rounded corners
      s.append('line').attr('x1', 89).attr('x2', 89).attr('y1', -36.8).attr('y2', 36.8).style('stroke', red).style('stroke-width', 0.35);
      s.append('path').attr('d', 'M89 -4 H84.5 A1.6 4 0 0 0 84.5 4 H89 Z')
        .style('fill', 'color-mix(in oklab, var(--rink-blue) 22%, transparent)').style('stroke', red).style('stroke-width', 0.3);
      s.append('rect').attr('x', 89).attr('y', -3).attr('width', 3.3).attr('height', 6).attr('rx', 1)
        .style('fill', 'none').style('stroke', red).style('stroke-width', 0.45);
      for (const fy of [-22, 22]) {
        s.append('circle').attr('cx', 69).attr('cy', fy).attr('r', 15).style('fill', 'none').style('stroke', red).style('stroke-width', 0.35);
        s.append('circle').attr('cx', 69).attr('cy', fy).attr('r', 1).style('fill', red);
        s.append('circle').attr('cx', 20).attr('cy', fy).attr('r', 1).style('fill', red);
      }
    }
    if (!half) {
      g.append('circle').attr('cx', 0).attr('cy', 0).attr('r', 15).style('fill', 'none').style('stroke', blue).style('stroke-width', 0.35);
      g.append('circle').attr('cx', 0).attr('cy', 0).attr('r', 0.8).style('fill', blue);
    }
    return g;
  }
  // Markers: goal = filled dot, saved = ring, missed = cross, blocked = small faint triangle; size grows with xG.
  function drawShots(g, shots, colorOf) {
    const r = (s) => (s.xg == null ? 0.9 : Math.max(s.res === 'G' ? 1.5 : 1.1, 0.9 + 3.6 * Math.sqrt(s.xg)));
    const order = { B: 0, M: 1, S: 2, G: 3 };
    const sorted = shots.slice().sort((a, b) => order[a.res] - order[b.res]);
    const sel = g.append('g').attr('class', 'shots').selectAll('path').data(sorted).join('path')
      .attr('transform', (s) => `translate(${s.x},${s.y})`)
      .attr('d', (s) => {
        const k = r(s);
        if (s.res === 'M') return `M${-k * 0.75},${-k * 0.75}L${k * 0.75},${k * 0.75}M${-k * 0.75},${k * 0.75}L${k * 0.75},${-k * 0.75}`;
        if (s.res === 'B') return `M${k * 1.2},0L${-k * 0.7},${-k}L${-k * 0.7},${k}Z`;
        return `M${-k},0a${k},${k} 0 1,0 ${2 * k},0a${k},${k} 0 1,0 ${-2 * k},0`;
      })
      .style('fill', (s) => (s.res === 'G' ? colorOf(s) : s.res === 'B' ? colorOf(s) : 'none'))
      .style('fill-opacity', (s) => (s.res === 'B' ? 0.28 : 1))
      .style('stroke', (s) => (s.res === 'B' ? 'none' : s.res === 'G' ? 'var(--color-panel)' : colorOf(s)))
      .style('stroke-width', (s) => (s.res === 'G' ? 0.45 : s.res === 'M' ? 0.5 : 0.55))
      .style('stroke-opacity', (s) => (s.res === 'M' ? 0.8 : 1));
    return sel;
  }
  // Point at a shot: nearest marker within a few feet of the pointer (works for the turned half rink too).
  function shotPicker(svg, g, shots, lines, open) {
    const node = svg.node();
    let last = null;
    const pick = (ev) => {
      const m = g.node().getScreenCTM();
      if (!m) return null;
      const pt = new DOMPoint(ev.clientX, ev.clientY).matrixTransform(m.inverse());
      const best = d3.least(shots, (s) => (s.x - pt.x) ** 2 + (s.y - pt.y) ** 2);
      return best && (best.x - pt.x) ** 2 + (best.y - pt.y) ** 2 < 36 ? best : null;
    };
    const ring = g.append('circle').attr('r', 4.2).style('fill', 'none').style('stroke', 'var(--color-fg)').style('stroke-width', 0.5).style('display', 'none');
    const show = (s) => {
      ring.style('display', null).attr('cx', s.x).attr('cy', s.y);
      const ls = lines(s);
      if (s.res === 'G' && open(s, true)) ls.push(matchMedia('(hover: hover)').matches ? 'Click to watch the goal' : 'Tap again to watch the goal');
      showTooltip(ring.node().getBoundingClientRect(), ls);
    };
    const hide = () => { ring.style('display', 'none'); hideTooltip(); last = null; };
    svg.on('pointermove', (ev) => { const s = pick(ev); if (s) { if (s !== last) { last = s; show(s); } } else if (last) hide(); })
      .on('pointerleave', hide)
      .on('click', (ev) => {
        const s = pick(ev);
        if (!s) { hide(); return; }
        if (s.res === 'G' && (ev.pointerType === 'mouse' || s === last)) open(s, false);
        last = s; show(s);
      });
    node.setAttribute('tabindex', '-1');
  }
  function openClip(url) { if (url) window.open(url, '_blank', 'noopener'); }

  function toggleGroup(label, options, value, onPick) {
    const box = document.createElement('div');
    box.className = 'hr-toggle'; box.setAttribute('role', 'group'); box.setAttribute('aria-label', label);
    for (const [v, text] of options) {
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'hr-tog'; b.textContent = text; b.setAttribute('aria-pressed', String(v === value));
      b.addEventListener('click', () => onPick(v));
      box.appendChild(b);
    }
    return box;
  }
  function shotKey() {
    const k = document.createElement('div');
    k.className = 'hr-key sm-key'; k.setAttribute('aria-hidden', 'true');
    k.innerHTML = '<span><i class="sm-sw sm-goal"></i>Goal</span><span><i class="sm-sw sm-saved"></i>Saved</span>' +
      '<span><i class="sm-sw sm-miss">×</i>Missed</span><span><i class="sm-sw sm-block"></i>Blocked</span><span class="sm-size">Bigger = better chance (xG)</span>';
    return k;
  }

  // --- the picked player's shots
  state.shotRange = 'season'; state.shotStr = 'all';
  dash.draw('playerShots', (el) => {
    const p = currentPlayer();
    if (!p || p.pos === 'G') { el.replaceChildren(); builtFrom.delete(el); return; }   // goalies: no shot map
    const f = flowFile(p.team);
    const ro = dash.data('rolling');
    const width = el.clientWidth;
    if (unchanged(el, [f.data, ro.data, dash.data('ratings').data, p.team, p.player_id, state.shotRange, state.shotStr, Math.round(width / 8)])) return;
    el.replaceChildren();
    const head = document.createElement('div'); head.className = 'sm-head';
    const h = document.createElement('h4'); h.textContent = 'Shot map';
    const redraw = () => { builtFrom.delete(el); dash.draw('playerShots'); };
    head.append(h,
      toggleGroup('Games', [['season', 'Season'], ['10', 'Last 10'], ['1', 'Last game']], state.shotRange, (v) => { state.shotRange = v; redraw(); }),
      toggleGroup('Situation', [['all', 'All'], ['EV', 'Even'], ['PP', 'Power play']], state.shotStr, (v) => { state.shotStr = v; redraw(); }));
    el.append(head);
    if (f.status === 'error') { el.append('Shot data failed to load.'); return; }
    if (f.status !== 'ok' || !f.data || ro.status !== 'ok') { const w = document.createElement('p'); w.className = 'hr-sub'; w.textContent = 'Loading shots…'; el.append(w); return; }
    const myGames = (groupOf(ro.data, 'teamPlayer', (r) => r.team + ',' + r.player_id).get(p.team + ',' + p.player_id) || [])
      .slice().sort((a, b) => (a.date < b.date ? -1 : 1));
    const pick = state.shotRange === 'season' ? myGames : myGames.slice(-(+state.shotRange));
    const ids = new Set(pick.map((r) => String(r.game_id)));
    const label = new Map();
    const shots = [];
    for (const g of f.data.games) {
      if (!ids.has(String(g.id))) continue;
      const home = g.home === p.team;
      label.set(g, (home ? 'vs ' + g.away : 'at ' + g.home) + ', ' + dateFmt(parseDate(g.date)));
      for (const s of shotsOf(g)) {
        if (s.shooter !== p.player_id || s.home !== home) continue;
        if (state.shotStr === 'EV' && s.str !== 'EV') continue;
        if (state.shotStr === 'PP' && s.str !== 'PP') continue;
        shots.push(Object.assign(Object.create(s), { game: g }));
      }
    }
    el.append(shotKey());
    const wrap = document.createElement('div'); wrap.className = 'sm-rink sm-half';
    el.append(wrap);
    const svg = d3.create('svg').attr('viewBox', '-44 -101.5 88 78').attr('width', '100%')
      .attr('role', 'img').attr('aria-label', p.name + "'s shot attempts: " + shots.length + ', ' + shots.filter((s) => s.res === 'G').length + ' goals');
    wrap.appendChild(svg.node());
    const g = drawRink(svg, true);
    drawShots(g, shots, () => dash.colors[0]);
    shotPicker(svg, g, shots, (s) => shotLines(s, null, label.get(s.game)), (s, test) => {
      const url = goalClip(s.game.id, s, p.team);
      if (!test) openClip(url);
      return !!url;
    });
    // summary
    const n = (k) => shots.filter((s) => s.res === k).length;
    const unblocked = shots.filter((s) => s.xg != null);
    const goals = n('G'), xg = d3.sum(unblocked, (s) => s.xg);
    const sum = document.createElement('p'); sum.className = 'sm-sum';
    if (!shots.length) { sum.textContent = 'No shot attempts in these games.'; el.append(sum); return; }
    const slot = unblocked.filter((s) => s.x >= 54 && s.x <= 89 && Math.abs(s.y) <= 22).length;
    const avgDist = d3.mean(unblocked, (s) => Math.hypot(89 - s.x, s.y));
    const diff = goals - xg;
    const games = pick.length;
    sum.textContent = shots.length + ' shot attempts in ' + games + (games === 1 ? ' game' : ' games') + ': ' +
      goals + (goals === 1 ? ' goal' : ' goals') + ', ' + n('S') + ' saved, ' + n('M') + ' missed, ' + n('B') + ' blocked. ' +
      goals + ' from ' + fmt1(xg) + ' expected goals' + (unblocked.length >= 15 ? ' (' + (Math.abs(diff) < 0.5 ? 'about as expected' : (diff > 0 ? fmt1(diff) + ' more than expected' : fmt1(-diff) + ' fewer than expected')) + ')' : '') +
      (unblocked.length ? '. Average distance ' + Math.round(avgDist) + ' ft; ' + Math.round(100 * slot / unblocked.length) + '% from the slot.' : '.');
    const note = document.createElement('p'); note.className = 'hr-sub sm-note';
    note.textContent = 'Slot: between the faceoff dots, from the top of the circles to the goal line. Blocked shots are drawn where they were blocked.';
    el.append(sum, note);
  });

  // --- the picked game: win chance, momentum and the shot map
  state.flowPer = 'all';
  dash.draw('gameFlow', (el) => {
    const cur = currentGame();
    const me = team();
    const f = flowFile(me);
    const width = el.clientWidth;
    if (!cur || !me) { el.replaceChildren(); return; }
    if (unchanged(el, [f.data, f.status, dash.data('ratings').data, dash.data('goals').data, cur.id, state.flowPer, Math.round(width / 8)])) return;
    el.replaceChildren();
    const head = document.createElement('div'); head.className = 'gf-head';
    const h = document.createElement('h3'); h.textContent = 'Game flow';
    const sub = document.createElement('p'); sub.className = 'hr-sub';
    sub.textContent = 'Win chance: the score, time left and skaters on the ice, starting from the pre-game odds (a model fitted on the last two seasons). ' +
      'Momentum: each shot pushes toward its team by its expected-goal value, fading over about two minutes.';
    head.append(h, sub);
    el.append(head);
    if (f.status === 'error') { el.append('Game flow failed to load.'); return; }
    if (f.status !== 'ok' || !f.data) { const w = document.createElement('p'); w.className = 'hr-sub'; w.textContent = 'Loading…'; el.append(w); return; }
    const game = f.data.games.find((x) => String(x.id) === String(cur.id));
    if (!game) { const w = document.createElement('p'); w.className = 'hr-sub'; w.textContent = 'No shot data for this game.'; el.append(w); return; }
    const isHome = game.home === me;
    const opp = isHome ? game.away : game.home;
    const mine = (s) => s.home === isHome;
    const colorOf = (s) => (mine(s) ? dash.colors[0] : OPP_COLOR);
    const shots = shotsOf(game);
    const end = game.len;
    const goals = shots.filter((s) => s.res === 'G').sort((a, b) => a.gt - b.gt);

    const key = document.createElement('div'); key.className = 'hr-key';
    key.setAttribute('aria-hidden', 'true');
    key.innerHTML = '<span><i class="hr-sw" style="background:var(--series-1)"></i></span><span><i class="hr-sw" style="background:var(--series-2)"></i></span>' +
      '<span><i class="gf-sw-pp"></i>Power play or extra attacker</span>';
    key.children[0].append(me); key.children[1].append(opp);
    el.append(key);

    // ----- charts: win chance on top, momentum below, one time axis
    const box = document.createElement('div'); box.className = 'hr-chart gf-chart';
    el.append(box);
    const W = Math.max(300, width || 600);
    const m = { l: 44, r: 14, t: 14 };
    const wpH = 150, gap = 30, moH = 108, axisH = 24;
    const H = m.t + wpH + gap + moH + axisH;
    const svg = d3.create('svg').attr('viewBox', `0 0 ${W} ${H}`).attr('width', '100%').attr('role', 'img')
      .attr('aria-label', me + ' win chance and momentum through the game against ' + opp);
    box.appendChild(svg.node());
    const x = d3.scaleLinear().domain([0, Math.max(end, 3600)]).range([m.l, W - m.r]);
    const yW = d3.scaleLinear().domain([0, 100]).range([m.t + wpH, m.t]);
    const moTop = m.t + wpH + gap, moMid = moTop + moH / 2;
    // power plays / extra attacker, shaded in the team's colour across both panels
    for (const [a, b, k] of game.spans || []) {
      const homeAdv = k.endsWith('h');
      const forMe = homeAdv === isHome;
      svg.append('rect').attr('x', x(a)).attr('width', Math.max(1, x(Math.min(b, end)) - x(a))).attr('y', m.t).attr('height', moTop + moH - m.t)
        .style('fill', forMe ? dash.colors[0] : OPP_COLOR).style('opacity', k.startsWith('EN') ? 0.07 : 0.11);
    }
    // periods
    const pers = [];
    for (let p = 1; (p - 1) * 1200 < end; p++) pers.push(p);
    pers.forEach((p) => {
      const a = (p - 1) * 1200, b = Math.min(p * 1200, Math.max(end, 3600));
      if (p > 1) svg.append('line').attr('x1', x(a)).attr('x2', x(a)).attr('y1', m.t).attr('y2', moTop + moH)
        .style('stroke', 'var(--cds-chart-grid)').style('stroke-dasharray', '3 3');
      svg.append('text').attr('class', 'lbl').attr('x', (x(a) + x(Math.min(b, p <= 3 ? p * 1200 : end))) / 2).attr('y', H - 6)
        .attr('text-anchor', 'middle').text(perName(p));
    });
    // win chance
    [0, 50, 100].forEach((v) => {
      svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', yW(v)).attr('y2', yW(v))
        .style('stroke', v === 50 ? 'var(--cds-chart-reference)' : 'var(--cds-chart-grid)').style('stroke-dasharray', v === 50 ? '5 4' : null);
      svg.append('text').attr('class', 'lbl').attr('x', m.l - 8).attr('y', yW(v) + 4).attr('text-anchor', 'end').text(v + '%');
    });
    svg.append('text').attr('class', 'lbl gf-title').attr('x', m.l).attr('y', m.t - 2).text(me + ' win chance');
    const step = f.data.step || 30;
    const wp = (game.wp || []).map((v, i, arr) => ({ t: i === arr.length - 1 ? end : Math.min(i * step, end), v: (isHome ? v : 1000 - v) / 10 }));
    if (wp.length) {
      svg.append('path').datum(wp).attr('d', d3.line().x((d) => x(d.t)).y((d) => yW(d.v)).curve(d3.curveStepAfter))
        .style('fill', 'none').style('stroke', dash.colors[0]).style('stroke-width', 2).style('stroke-linejoin', 'round');
    }
    const wpAt = (t) => { if (!wp.length) return null; const i = Math.min(wp.length - 2, Math.floor(t / step)); return wp[Math.max(0, i)].v; };
    // momentum: each unblocked shot pushes toward its team by its xG, fading over about two minutes (empty-net shots left out)
    const TAU = 120, MSTEP = 15;
    const flowShots = shots.filter((s) => s.xg != null && s.str !== 'EN');
    const mo = [];
    for (let t = 0; t <= end; t += MSTEP) {
      let v = 0;
      for (const s of flowShots) if (s.gt <= t && t - s.gt < TAU * 6) v += (mine(s) ? 1 : -1) * s.xg * Math.exp(-(t - s.gt) / TAU);
      mo.push({ t, v: v * 60 / TAU });
    }
    const moMax = Math.max(0.2, d3.max(mo, (d) => Math.abs(d.v)) || 0);
    const yM = d3.scaleLinear().domain([-moMax, moMax]).range([moTop + moH, moTop]);
    svg.append('text').attr('class', 'lbl gf-title').attr('x', m.l).attr('y', moTop - 6).text('Momentum');
    svg.append('path').datum(mo).attr('d', d3.area().x((d) => x(d.t)).y0(yM(0)).y1((d) => yM(Math.max(0, d.v))).curve(d3.curveMonotoneX))
      .style('fill', dash.colors[0]).style('opacity', 0.55);
    svg.append('path').datum(mo).attr('d', d3.area().x((d) => x(d.t)).y0(yM(0)).y1((d) => yM(Math.min(0, d.v))).curve(d3.curveMonotoneX))
      .style('fill', OPP_COLOR).style('opacity', 0.55);
    svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', moMid).attr('y2', moMid).style('stroke', 'var(--cds-chart-reference)');
    svg.append('text').attr('class', 'lbl').attr('x', m.l - 8).attr('y', moTop + 10).attr('text-anchor', 'end').text(me);
    svg.append('text').attr('class', 'lbl').attr('x', m.l - 8).attr('y', moTop + moH).attr('text-anchor', 'end').text(opp);
    // goals: on the win-chance line, and as ticks at the momentum edge
    goals.forEach((s) => {
      const v = wpAt(s.gt + 1);
      const c = colorOf(s);
      if (v != null) svg.append('circle').attr('cx', x(s.gt)).attr('cy', yW(v)).attr('r', 4.5)
        .style('fill', 'var(--color-panel)').style('stroke', c).style('stroke-width', 2.5);
      svg.append('line').attr('x1', x(s.gt)).attr('x2', x(s.gt)).attr('y1', mine(s) ? moTop : moTop + moH).attr('y2', mine(s) ? moTop + 9 : moTop + moH - 9)
        .style('stroke', c).style('stroke-width', 2);
    });
    // readout + crosshair
    const read = document.createElement('p'); read.className = 'gf-read'; read.setAttribute('aria-live', 'polite');
    const score = (t) => { let a = 0, b = 0; goals.forEach((s) => { if (s.gt <= t) { if (mine(s)) a++; else b++; } }); return me + ' ' + a + '–' + b + ' ' + opp; };
    const idle = () => {
      const first = wp.length ? wp[0].v : null;
      read.textContent = (first != null ? me + ' started with a ' + Math.round(first) + '% win chance. ' : '') + 'Point at or tap the charts to replay the game.';
    };
    idle();
    el.append(read);
    const cross = svg.append('line').attr('y1', m.t).attr('y2', moTop + moH).style('stroke', 'var(--color-fg-muted)').style('display', 'none');
    let mapHighlight = () => {};
    const move = (ev) => {
      const [px] = d3.pointer(ev, svg.node());
      const sx = px * W / svg.node().getBoundingClientRect().width;
      const t = Math.max(0, Math.min(end, Math.round(x.invert(sx))));
      cross.style('display', null).attr('x1', x(t)).attr('x2', x(t));
      const v = wpAt(t), mv = mo[Math.min(mo.length - 1, Math.round(t / MSTEP))].v;
      const push = Math.abs(mv) < 0.02 ? 'even' : (mv > 0 ? me : opp) + ' pushing (' + fmt2(Math.abs(mv)) + ' xG/min)';
      read.textContent = gameClock(t) + ' · ' + score(t) + (v != null ? ' · ' + me + ' win chance ' + (v > 99.5 ? 'over 99' : v < 0.5 ? 'under 1' : Math.round(v)) + '%' : '') + ' · ' + push;
      mapHighlight(t);
    };
    svg.append('rect').attr('x', m.l).attr('y', m.t).attr('width', W - m.l - m.r).attr('height', moTop + moH - m.t).style('fill', 'transparent')
      .on('pointermove', move).on('pointerdown', move)
      .on('pointerleave', () => { cross.style('display', 'none'); idle(); mapHighlight(null); });

    // ----- shot map: me attacking right, the opponent left
    const mapHead = document.createElement('div'); mapHead.className = 'sm-head';
    const mh = document.createElement('h4'); mh.textContent = 'Shot map';
    const perOpts = [['all', 'All']].concat(pers.map((p) => [String(p), perName(p)]));
    mapHead.append(mh, toggleGroup('Period', perOpts, state.flowPer, (v) => { state.flowPer = v; builtFrom.delete(el); dash.draw('gameFlow'); }));
    el.append(mapHead, shotKey());
    const mapShots = shots.filter((s) => state.flowPer === 'all' || String(s.per) === state.flowPer)
      .map((s) => Object.assign(Object.create(s), mine(s) ? {} : { x: -s.x, y: -s.y }));
    const wrap = document.createElement('div'); wrap.className = 'sm-rink sm-full';
    const dir = document.createElement('div'); dir.className = 'sm-dir'; dir.setAttribute('aria-hidden', 'true');
    const dl = document.createElement('span'), dr = document.createElement('span');
    dl.textContent = '← ' + opp + ' shooting'; dr.textContent = me + ' shooting →';
    dl.style.color = OPP_COLOR; dr.style.color = dash.colors[0];
    dir.append(dl, dr);
    wrap.append(dir);
    el.append(wrap);
    const msvg = d3.create('svg').attr('viewBox', '-101 -43.5 202 87').attr('width', '100%').attr('role', 'img')
      .attr('aria-label', 'Shot map: ' + me + ' shooting right, ' + opp + ' shooting left');
    wrap.appendChild(msvg.node());
    const mg = drawRink(msvg, false);
    const marks = drawShots(mg, mapShots, colorOf);
    shotPicker(msvg, mg, mapShots, (s) => shotLines(s, mine(s) ? me : opp, null), (s, test) => {
      const url = goalClip(game.id, s, mine(s) ? me : opp);
      if (!test) openClip(url);
      return !!url;
    });
    mapHighlight = (t) => {
      if (t == null) { marks.style('opacity', null); return; }
      marks.style('opacity', (s) => (s.gt <= t && s.gt > t - 120 ? 1 : 0.12));
    };
    // totals
    const tot = (own) => {
      const ss = mapShots.filter((s) => mine(s) === own);
      return { sog: ss.filter((s) => s.res === 'S' || s.res === 'G').length, att: ss.length, xg: d3.sum(ss, (s) => s.xg || 0), g: ss.filter((s) => s.res === 'G').length };
    };
    const a = tot(true), b = tot(false);
    const sum = document.createElement('p'); sum.className = 'sm-sum';
    sum.textContent = (state.flowPer === 'all' ? '' : perName(+state.flowPer) + ': ') +
      me + ' ' + a.sog + ' shots on goal (' + a.att + ' attempts), ' + fmt1(a.xg) + ' expected goals, ' + a.g + (a.g === 1 ? ' goal' : ' goals') + ' · ' +
      opp + ' ' + b.sog + ' shots on goal (' + b.att + ' attempts), ' + fmt1(b.xg) + ' expected goals, ' + b.g + (b.g === 1 ? ' goal' : ' goals') + '.';
    el.append(sum);
  });
})();

// ---- static-site extras
(function () {
  const when = d3.timeFormat('%b %-d, %Y at %-I:%M %p');
  dash.draw('updatedAt', (el) => {
    const m = dash.data('meta');
    if (m.status !== 'ok' || !m.data) { el.textContent = '—'; return; }
    const at = m.data.generated_at ? new Date(m.data.generated_at) : null;
    el.textContent = 'Data updated ' + (at && !isNaN(at) ? when(at) + ' your time' : m.data.generated)
      + (m.data.last_game_day ? ' · games through ' + m.data.last_game_day : '');
  });
})();


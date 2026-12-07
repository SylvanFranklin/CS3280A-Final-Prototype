'use strict';
/*
 * SmartData prototype UI. Data and flag logic live in data.js.
 * Pages are addressed by URL hash (#/varsity/p/amelia-hall/analysis), so the
 * browser back button, refresh and bookmarks all work.
 */

// ---------- persistence ----------
const STORE_KEY = 'smartdata-v2';
const blankStore = () => ({ plans: {}, notes: {}, reviewed: {}, dismissed: {}, feedback: [], synced: [], customTeams: [], shareRequests: {}, notifRead: [], window: '7 days' });
let store = (() => { try { return { ...blankStore(), ...JSON.parse(localStorage.getItem(STORE_KEY)) } } catch { return blankStore() } })();
// Saving can fail (storage full or blocked). Say so and offer a retry instead of failing silently.
const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(store)); ui.saveFailed = false; return true } catch (err) { console.error(err); ui.saveFailed = true; return false } };
syncedIds = new Set(store.synced);
const authed = () => sessionStorage.getItem('smartdata-auth') || localStorage.getItem('smartdata-auth');

// ---------- ui state (not persisted) ----------
const ui = { overlay: null, query: '', filter: 'All', sort: 'Last name', showReviewed: true, chat: { ctx: null, threads: {} }, loginErrors: {}, forgotSent: null, editingNote: false, feedbackOpen: false, lastRoute: '' };

// ---------- helpers ----------
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = n => n.split(' ').map(x => x[0]).join('');
const btn = (label, action, cls = 'link', attrs = '') => `<button type="button" class="${cls}" data-action="${action}" ${attrs}>${label}</button>`;
const a = (href, label, cls = 'link', attrs = '') => `<a class="${cls}" href="${href}" ${attrs}>${label}</a>`;
const chip = (text, color = '') => `<span class="chip ${color}">${esc(text)}</span>`;
const TONE = { bad: 'red', watch: 'amber', good: 'green', neutral: '' };
const statusChip = p => chip(p.status, p.status === 'Full go' ? 'green' : p.status === 'Out' ? 'red' : 'amber');
// New plans/notes are stamped with the demo date so they line up with the sample data.
const nowStamp = () => { const n = new Date(); return new Date(TODAY.getFullYear(), TODAY.getMonth(), TODAY.getDate(), n.getHours(), n.getMinutes()).toISOString() };
const shortDate = d => fmtDate(d);
const her = 'her';
const avgLabel = () => store.window === 'Season' ? 'season avg' : `${winDays()}-day avg`;

// ---------- icons ----------
const svgIcon = (d, size = 16) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
const BELL = 'M12 22a2.5 2.5 0 0 0 2.5-2.5h-5A2.5 2.5 0 0 0 12 22zm7-6v-5a7 7 0 0 0-5.5-6.8v-.7a1.5 1.5 0 0 0-3 0v.7A7 7 0 0 0 5 11v5l-2 2v1h18v-1z';
// One icon per trend category, so a trend can be recognized without reading its name.
const GROUP_ICON = {
  'Workload & intensity': ['M13 2 4 14h6l-1 8 9-12h-6z', 'work'],
  'Injury risk': ['M10 3h4v7h7v4h-7v7h-4v-7H3v-4h7z', 'injury'],
  'Strength & power': ['M2 9h3v6H2zM19 9h3v6h-3zM6 6h3v12H6zM15 6h3v12h-3zM9 11h6v2H9z', 'strength'],
  'Recovery & readiness': ['M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z', 'recovery'],
};
const groupIcon = g => { const i = GROUP_ICON[g]; return i ? `<span class="gicon ${i[1]}" title="${esc(g)}">${svgIcon(i[0], 14)}</span>` : '' };

const allTeams = () => TEAMS.concat(store.customTeams.map(t => ({ ...t, players: [], custom: true })));
const getTeam = id => allTeams().find(t => t.id === id);
const getPlayer = (team, pid) => team?.players.find(p => p.id === pid);
const teamLabel = t => `${t.name} · ${t.level}`;
const winDays = () => WINDOWS[store.window] || 7;
const winLabel = () => store.window === 'Season' ? 'season to date' : `last ${store.window}`;

const flagCache = new Map();
const flags = p => { if (!flagCache.has(p.id)) flagCache.set(p.id, flagsFor(p)); return flagCache.get(p.id) };
const isReviewed = p => { const f = flags(p)[0]; return f && store.reviewed[p.id]?.key === f.key };
/**
 * One shared concern ranking, used by the dashboard, Flags page, player page,
 * Agent analysis and chat so they all say the same word in the same order.
 * Level comes from how far outside normal her worst metric is; a leg strength
 * gap over the 10% return-to-play line always makes a balance flag High.
 */
const CONCERN_RANK = { High: 3, Elevated: 2, Moderate: 1 };
const CONCERN_COLOR = { High: 'red', Elevated: 'amber', Moderate: '' };
function concernOf(p) {
  const fl = flags(p); if (!fl.length) return null;
  const sev = Math.max(...fl.map(x => x.severity));
  let level = sev >= 2 ? 'High' : sev >= 1.4 ? 'Elevated' : 'Moderate';
  if (['balance', 'imbalance'].includes(fl[0].key) && fl.some(x => x.key === 'imbalance' && x.current >= 10)) level = 'High';
  return { level, rank: CONCERN_RANK[level], sev, out: p.status === 'Out' };
}
// Reviewed last; then higher concern; at the same level, players already Out (being managed) go below active ones.
const byConcern = (x, y) => { const a = concernOf(x), b = concernOf(y); return isReviewed(x) - isReviewed(y) || b.rank - a.rank || a.out - b.out || b.sev - a.sev };
const concernChips = p => { const c = concernOf(p); return `${chip(c.level, CONCERN_COLOR[c.level])}${c.out ? ` ${chip('Out', 'red')}` : ''}` };
const teamSeriesCache = new Map();
const tSeries = (team, key) => { const k = team.id + key; if (!teamSeriesCache.has(k)) teamSeriesCache.set(k, teamSeries(team, key)); return teamSeriesCache.get(k) };
const teamStat = (team, key, days) => stat(tSeries(team, key), key, days);
const clearCaches = () => { flagCache.clear(); teamSeriesCache.clear() };

// ---------- routing ----------
function parseRoute() {
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const parts = path.split('/').filter(Boolean).map(decodeURIComponent);
  const query = Object.fromEntries(new URLSearchParams(qs || ''));
  return { parts, query };
}
const go = href => { location.hash = href };
const teamHref = (t, rest = '') => `#/${t.id}${rest}`;
const playerHref = (p, rest = '', from = '') => `#/${p.teamId}/p/${p.id}${rest}${from ? `?from=${from}` : ''}`;

// ---------- formatting ----------
function flagHeadline(p, f) {
  const k = f.key, m = f.metric;
  if (k === 'balance') { const left = f.current >= 50, share = Math.round(left ? f.current : 100 - f.current), norm = Math.round(left ? f.normal : 100 - f.normal); return { title: `${left ? 'Left' : 'Right'} leg carrying ${share}% of ${her} load`, sub: `Her normal is ${norm}%. Most athletes sit near 50%.` } }
  if (k === 'imbalance') return { title: `Leg strength gap at ${Math.round(f.current)}%`, sub: `Her normal is ${Math.round(f.normal)}%. The common return-to-play line is 10%.` };
  if (k === 'acwr') return { title: `Workload ratio at ${f.current.toFixed(2)}×`, sub: 'This week vs. her past 4 weeks. The usual safe range is 0.8–1.3×.' };
  return { title: `${m.name} ${f.diff > 0 ? 'up' : 'down'} ${Math.abs(f.pct).toFixed(0)}%`, sub: `${fmt(k, f.current)} ${m.unit} vs. her normal of ${fmt(k, f.normal)}.` };
}
const flagShort = (p, f) => flagHeadline(p, f).title;
const windowNote = `Last ${FLAG_WINDOW} days vs. her normal (${shortDate(SEASON_START)} – ${shortDate(dateAt(NORMAL_DAYS - 1))})`;

// ---------- chart ----------
const TONE_COLOR = { bad: '#db3d3d', watch: '#e08a00', good: '#17995c', neutral: '#2663eb' };
function chart(series, key, { days = winDays(), normal, spread, large = false, markers = [], compare = null, tone = 'neutral', H: forcedH, W: forcedW } = {}) {
  const col = TONE_COLOR[tone] || TONE_COLOR.neutral;
  const W = forcedW || (large ? 1200 : 300), H = forcedH || (large ? 320 : 96), padL = large ? 52 : 4, padR = 6, padT = 10, padB = large ? 6 : 4;
  const start = Math.max(0, N_DAYS - days);
  const pts = []; for (let i = start; i < N_DAYS; i++) if (series[i] != null) pts.push([i, series[i]]);
  const cmp = compare ? compare.slice(start).map((v, j) => v == null ? null : [start + j, v]).filter(Boolean) : [];
  if (!pts.length) return `<div class="chart-empty muted small">No data in this period</div>`;
  const band = normal != null ? [normal - Math.max(spread || 0, Math.abs(normal) * 0.02), normal + Math.max(spread || 0, Math.abs(normal) * 0.02)] : null;
  const vals = pts.map(p => p[1]).concat(cmp.map(p => p[1]), band || []);
  let lo = Math.min(...vals), hi = Math.max(...vals); const pad = (hi - lo || 1) * 0.12; lo -= pad; hi += pad;
  const x = i => padL + (i - start) / Math.max(1, N_DAYS - 1 - start) * (W - padL - padR);
  const y = v => padT + (1 - (v - lo) / (hi - lo)) * (H - padT - padB);
  const line = arr => arr.map(([i, v]) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
  const last = pts.at(-1);
  let svg = `<svg class="spark ${large ? 'large' : ''}" viewBox="0 0 ${W} ${H}" role="img" aria-label="__ARIA__">`;
  if (band) svg += `<rect x="${padL}" width="${W - padL - padR}" y="${y(band[1]).toFixed(1)}" height="${Math.max(2, y(band[0]) - y(band[1])).toFixed(1)}" fill="#e9f6ee"/><line x1="${padL}" x2="${W - padR}" y1="${y(normal).toFixed(1)}" y2="${y(normal).toFixed(1)}" stroke="#8fcfa8" stroke-dasharray="4 4" stroke-width="1"/>`;
  if (large) for (const t of [hi - pad, (hi + lo) / 2, lo + pad]) svg += `<text x="${padL - 6}" y="${y(t) + 4}" text-anchor="end" class="axis">${esc(fmtAxis(key, t))}</text>`;
  for (const mk of markers) if (mk.i >= start) svg += `<line x1="${x(mk.i)}" x2="${x(mk.i)}" y1="${padT + (mk.n ? 22 : 0)}" y2="${H - padB}" stroke="#734de5" stroke-dasharray="3 3"/>${mk.n ? `<circle cx="${x(mk.i)}" cy="${padT + 10}" r="11" fill="#734de5"/><text x="${x(mk.i)}" y="${padT + 14.5}" text-anchor="middle" class="badge-num">${mk.n}</text>` : large ? `<text x="${x(mk.i) + 5}" y="${padT + 10}" class="axis marker">${esc(mk.label)}</text>` : ''}`;
  if (cmp.length) svg += `<polyline points="${line(cmp)}" fill="none" stroke="#b6bdca" stroke-width="${large ? 1.5 : 1}" stroke-dasharray="5 4"/>`;
  svg += `<polyline points="${line(pts)}" fill="none" stroke="${col}" stroke-width="${large ? 2.4 : 1.8}" stroke-linejoin="round" stroke-linecap="round"/>`;
  // Red dots mark genuinely unusual days: more than 2 standard deviations from normal in the risky
  // direction. Session metrics are compared with the normal for the same kind of day, because match
  // days are naturally bigger than training days (otherwise every match would show as a red dot).
  let typed = null;
  if (normal != null && M[key].kind === 'session') {
    const g = {}; for (let i = 0; i < NORMAL_DAYS; i++) if (series[i] != null) (g[dayType(i)] ||= []).push(series[i]);
    typed = Object.fromEntries(Object.entries(g).map(([t, arr]) => [t, { m: mean(arr), s: sd(arr) }]));
  }
  const limits = i => {
    const t = typed?.[dayType(i)], m = t ? t.m : normal, s = t ? t.s : spread || 0;
    if (m == null) return null; const w = Math.max(2 * s, Math.abs(m) * 0.04); return [m - w, m + w];
  };
  const outside = (i, v) => { const L = limits(i), r = M[key].risk; if (!L) return false; const hi = v > L[1], lo = v < L[0]; return r === 'both' ? hi || lo : r === 'up' ? hi : r === 'down' ? lo : false };
  let unusual = 0;
  for (const [i, v] of pts) { const o = outside(i, v); if (o) unusual++; if (large && pts.length < 60 || o) svg += `<circle cx="${x(i)}" cy="${y(v)}" r="${large ? 3.2 : 2}" fill="${o ? '#db3d3d' : col}"/>` }
  svg += `<circle cx="${x(last[0])}" cy="${y(last[1])}" r="${large ? 5 : 3.2}" fill="${col}" stroke="#fff" stroke-width="1.5"/>`;
  if (large) { const w = (W - padL - padR) / Math.max(1, pts.length); for (const [i, v] of pts) svg += `<rect x="${x(i) - w / 2}" y="0" width="${w}" height="${H}" fill="transparent"><title>${esc(fmtDate(dateAt(i), { weekday: 'short', month: 'short', day: 'numeric' }))}: ${esc(fmt(key, v))} ${esc(M[key].unit)}</title></rect>` }
  svg += '</svg>';
  // Text alternative for screen readers: what the line shows, not just which chart it is.
  const u = M[key].unit ? ` ${M[key].unit}` : '', f = v => fmt(key, v) + u;
  const toneWord = { bad: 'outside her normal range', watch: 'drifting toward the edge of her normal range', good: 'improving', neutral: 'steady' }[tone] || '';
  const desc = [`${M[key].name}, ${shortDate(dateAt(pts[0][0]))} to ${shortDate(dateAt(last[0]))}`, `latest ${f(last[1])}`, `range ${fmt(key, Math.min(...pts.map(q => q[1])))} to ${fmt(key, Math.max(...pts.map(q => q[1])))}`,
    band ? `her normal ${fmt(key, band[0])} to ${fmt(key, band[1])}` : '', compare ? 'dashed gray line is the comparison' : '', toneWord ? `trend ${toneWord}` : '', normal != null ? `${unusual} unusual day${unusual === 1 ? '' : 's'}` : ''].filter(Boolean).join('; ');
  svg = svg.replace('__ARIA__', esc(desc) + '.');
  const mid = Math.round((start + N_DAYS - 1) / 2);
  return svg + `<div class="chart-labels" ${large ? `style="padding-left:${padL / W * 100}%"` : ''}><span>${shortDate(dateAt(start))}</span><span>${shortDate(dateAt(mid))}</span><span>${shortDate(dateAt(N_DAYS - 1))}</span></div>`;
}
const fmtAxis = (key, v) => key === 'balance' ? `${Math.round(v)}%` : key === 'acwr' ? `${v.toFixed(1)}×` : M[key].dp ? v.toFixed(1) : Math.round(v);
const legend = () => `<div class="legend"><span><i class="dot red"></i>Outside her normal range</span><span><i class="dot amber"></i>Drifting toward it</span><span><i class="dot green"></i>Improving</span><span><i class="dot blue"></i>Steady</span><span><i class="swatch"></i>Shaded band = her normal range</span><span><i class="dot red small"></i>Red dots = unusual days</span></div>`;

function windowToggle() {
  return `<div class="segmented" role="group" aria-label="Time window">${Object.keys(WINDOWS).map(w => btn(w, 'window', `filter ${store.window === w ? 'active' : ''}`, `data-value="${w}" aria-pressed="${store.window === w}"`)).join('')}</div>`;
}

function trendCard(href, key, s, series, p) {
  if (p && !sharesKey(p, key)) return lockedCard(p, key, href);
  const m = M[key];
  return `<a class="card trend-card tone-${s.tone}" href="${href}"><span class="trend-top"><strong class="trend-name">${groupIcon(m.group)}${esc(m.name)}</strong><span class="arrow">→</span></span><p class="trend-value"><strong>${esc(fmt(key, s.current))}</strong> <span class="muted small">${esc(m.unit)}</span> <span class="tiny muted">· ${esc(avgLabel())}</span></p><div>${chip(s.text, TONE[s.tone])}${!p && WELLNESS_KEYS.includes(key) && ui.team ? ` <span class="tiny muted">${ui.team.players.filter(x => x.sharing?.wellness).length} of ${ui.team.players.length} share</span>` : ''}</div>${chart(series, key, { days: M[key].kind === 'test' ? Math.max(winDays(), 42) : winDays(), normal: s.normal, spread: s.spread, tone: s.tone })}</a>`;
}

// ---------- notifications: data syncs, re-checks due and staff messages (flags stay on the Flags page) ----------
function notifItems(team) {
  const teams = team?.players.length ? [team] : TEAMS, today = N_DAYS - 1, out = [];
  for (const t of teams) {
    const stale = t.players.filter(p => p.stale && !syncedIds.has(p.id));
    for (const p of t.players) {
      if (p.stale && !syncedIds.has(p.id)) out.push({ id: `sync-${p.id}`, kind: 'sync', icon: '⟳', title: `${p.name}’s wearable hasn’t synced`, sub: `No data since ${shortDate(p.stale)}. Open her page to retry the sync.`, href: playerHref(p), when: 'Today' });
      for (const it of store.plans[p.id]?.items || []) if (it.due && !it.done && dayIndex(it.due) <= today) out.push({ id: `due-${it.id}`, kind: 'step', icon: '↻', title: `Re-check due for ${p.first}`, sub: it.text, href: playerHref(p, '/plan'), when: dayIndex(it.due) < today ? 'Overdue' : 'Today' });
      if (store.shareRequests[p.id]) out.push({ id: `share-${p.id}`, kind: 'msg', icon: '✉', title: `Sharing request sent to ${p.first}`, sub: 'Waiting for her answer. Nothing changes unless she says yes.', href: `${playerHref(p)}?tab=athlete`, when: shortDate(store.shareRequests[p.id]) });
      for (const n of p.seedNotes) if (today - dayIndex(n[1]) <= 8 && !/Grace/.test(n[0])) out.push({ id: `note-${p.id}-${n[1]}`, kind: 'msg', icon: '✉', title: `${n[0]} left a note on ${p.name}`, sub: n[2].length > 100 ? n[2].slice(0, 99) + '…' : n[2], href: `${playerHref(p)}?tab=notes`, when: shortDate(n[1]), day: dayIndex(n[1]) });
    }
    out.push({ id: `synced-${t.id}-${today}`, kind: 'ok', icon: '✓', title: `${t.level} data synced`, sub: `${t.lastSync}. ${t.players.length - stale.length} of ${t.players.length} devices are up to date.`, href: teamHref(t), when: 'Today' });
  }
  const order = { sync: 0, step: 1, msg: 2, ok: 3 };
  return out.sort((a, b) => order[a.kind] - order[b.kind] || (b.day ?? today) - (a.day ?? today));
}
const unreadNotifs = team => notifItems(team).filter(n => !store.notifRead.includes(n.id));
const bellBtn = team => { const n = unreadNotifs(team).length; return btn(`${svgIcon(BELL, 18)}${n ? `<span class="badge" aria-hidden="true">${n}</span>` : ''}`, 'notifs', 'icon-btn bell', `aria-label="Notifications${n ? `, ${n} unread` : ''}"`) };

// ---------- layout ----------
function header(team) {
  const home = team ? teamHref(team) : '#/teams';
  return `<header class="header"><a href="${home}" class="brand" aria-label="SmartData home"><span class="logo">S</span>SmartData</a>${team ? `<a class="team-pill" href="#/teams" title="Switch team" aria-label="${esc(team.level)} team. Switch team">${esc(team.level)} <span aria-hidden="true">⇄</span></a>` : ''}<span class="header-spacer"></span>${team && team.players.length ? btn(`⌕ &nbsp; Search ${esc(team.level)} roster… <kbd>/</kbd>`, 'search', 'search-trigger', 'aria-label="Search roster"') : ''}${btn('?', 'help', 'icon-btn help', 'aria-label="Help and glossary"')}${bellBtn(team)}${btn('<span aria-hidden="true">☰</span><span class="menu-word">Menu</span>', 'menu', 'icon-btn menu-btn', 'aria-label="Open menu"')}</header><div class="demo-banner"><strong>Prototype demo:</strong> sample data for illustration. Plans, notes and reviews save in this browser. “Today” is ${fmtDate(TODAY, { weekday: 'long', month: 'long', day: 'numeric' })}.</div>${ui.saveFailed ? `<div class="warn save-warn" role="alert"><span>⚠ <strong>Your last change wasn’t saved.</strong> This browser’s storage is full or blocked. The change is on screen but will be lost if you refresh.</span>${btn('Try saving again', 'retry-save', 'btn small')}</div>` : ''}`;
}
const shell = (team, body) => `${header(team)}<main class="shell" id="main">${body}</main>`;
const back = (href, label) => `<a class="link back" href="${href}">← ${esc(label)}</a>`;
const agentBtn = (label, ctx, q = '') => btn(`✦ &nbsp;${esc(label)}`, 'chat', 'btn agent', `data-ctx="${esc(ctx)}" ${q ? `data-q="${esc(q)}"` : ''}`);

// ---------- pages: auth ----------
function loginPage() {
  const e = ui.loginErrors;
  return `<header class="header"><span class="brand"><span class="logo">S</span>SmartData</span></header><main class="login-wrap"><form class="card login" id="login-form" novalidate><div><h1>Welcome back</h1><p class="muted" style="margin-top:8px">Sign in to SmartData</p></div>
  <label>Work email<input class="input ${e.email ? 'invalid' : ''}" type="email" name="email" placeholder="grace@uvm.edu" autocomplete="username" value="${esc(e.emailValue || '')}" aria-invalid="${!!e.email}" aria-describedby="email-err">${e.email ? `<span class="error" id="email-err">${esc(e.email)}</span>` : ''}</label>
  <label>Password<input class="input ${e.password ? 'invalid' : ''}" type="password" name="password" placeholder="Enter your password" autocomplete="current-password" aria-invalid="${!!e.password}" aria-describedby="pw-err">${e.password ? `<span class="error" id="pw-err">${esc(e.password)}</span>` : ''}</label>
  <div class="row between wrap"><label class="row small" style="display:flex;font-weight:400"><input type="checkbox" name="remember"> Remember me on this computer</label>${a('#/forgot', 'Forgot password?')}</div>
  <button class="btn full" type="submit">Log in →</button>${btn('University single sign-on', 'sso', 'btn secondary full')}
  <p class="small muted">Demo: any valid email and a password of 6+ characters will sign you in.</p></form></main><p class="login-footer muted small">Athlete insights. Clearer decisions.</p>`;
}
function forgotPage() {
  return `<header class="header"><span class="brand"><span class="logo">S</span>SmartData</span></header><main class="login-wrap"><form class="card login" id="forgot-form" novalidate>${back('#/login', 'Back to log in')}<div><h1>Reset your password</h1><p class="muted" style="margin-top:8px">${ui.forgotSent ? `If an account exists for <strong>${esc(ui.forgotSent)}</strong>, a reset link is on its way. It expires in 30 minutes.` : 'Enter your work email and we’ll send you a reset link.'}</p></div>${ui.forgotSent ? a('#/login', 'Return to log in →', 'btn full center') : `<label>Work email<input class="input" type="email" name="email" placeholder="grace@uvm.edu" required></label><span class="error" id="forgot-err"></span><button class="btn full" type="submit">Send reset link</button>`}</form></main>`;
}

// ---------- pages: teams ----------
function teamsPage() {
  const cards = allTeams().map(t => {
    const fl = t.players.filter(p => flags(p).length).length;
    return `<article class="card team-card"><div class="row between wrap"><h1 style="font-size:26px">${esc(teamLabel(t))}</h1>${t.custom ? chip('Waiting for first sync', 'amber') : fl ? chip(`${fl} flagged`, 'red') : chip('No flags', 'green')}</div><div class="team-details muted"><span>${esc(t.coach)}</span><span>${t.players.length} players</span><span>Last sync: ${esc(t.lastSync)}</span></div>${a(teamHref(t), `Open ${esc(t.level)} overview →`, 'btn full center')}</article>`;
  }).join('');
  return shell(null, `<div class="team-wrap"><h1>Select your team</h1><p class="muted" style="margin:8px 0 26px">Choose a team to view its overview.</p><div class="stack">${cards}<button type="button" class="card add-team" data-action="add-team"><strong>+ Add a team</strong><span class="muted small">Connect a new roster and its data sources</span></button></div><div class="row between" style="margin-top:28px">${btn('← Log out', 'logout', 'btn secondary')}${agentBtn('Ask Agent', 'team:varsity')}</div></div>`);
}

// ---------- pages: dashboard ----------
function dashboardPage(team) {
  if (!team.players.length) return shell(team, `${back('#/teams', 'All teams')}<section class="card pad empty-state"><h1>${esc(teamLabel(team))}</h1><p class="muted" style="margin:12px 0 20px">This team is connected but SmartData hasn’t received any data yet. Data from ${esc(team.sources.join(', ') || 'your devices')} will appear here after the first sync, usually overnight.</p><div class="row wrap">${btn('Check for data now', 'custom-sync', 'btn')}${btn('Remove team', 'remove-team', 'btn secondary', `data-team="${team.id}"`)}</div></section>`);
  const ps = team.players, n = ps.length;
  const count = s => ps.filter(p => p.status === s).length;
  const flagged = ps.filter(p => flags(p).length).sort(byConcern);
  const stale = ps.filter(p => p.stale && !syncedIds.has(p.id));
  const d = winDays();
  const cards = ['distance', 'load', 'sleep', 'hrv'].map(k => trendCard(teamHref(team, `/trends/${k}`), k, teamStat(team, k, d), tSeries(team, k))).join('');
  const pct = st => count(st) / n * 100;
  return shell(team, `${back('#/teams', 'All teams')}<section class="card pad dash-top"><div><h1>${esc(team.name)} · ${esc(team.level)}</h1><p class="muted">Fall 2026 season · ${n} players · Data synced ${esc(team.lastSync.toLowerCase())} · ${a(teamHref(team, '/roster'), 'View all players →')}</p></div>
  <div class="dash-avail"><div class="upper">Availability today</div><div class="stackbar" aria-hidden="true" style="margin:10px 0"><span style="width:${pct('Full go')}%;background:#17995c"></span><span style="width:${pct('Modified')}%;background:#f0a020"></span><span style="width:${pct('Out')}%;background:#db3d3d"></span></div><div class="row wrap small" style="gap:18px">${a(teamHref(team, '/roster?status=Full go'), `<strong>${count('Full go')}</strong> full go`, 'plain')}${a(teamHref(team, '/roster?status=Modified'), `<strong>${count('Modified')}</strong> modified`, 'plain')}${a(teamHref(team, '/roster?status=Out'), `<strong>${count('Out')}</strong> out`, 'plain')}</div></div></section>
  <div class="dashboard"><section class="card list-card"><div class="section-head" style="padding:24px 28px;margin:0"><div class="row wrap"><h2>Flagged players</h2>${chip(`${flagged.length} flagged`, flagged.length ? 'red' : 'green')}</div>${a(teamHref(team, '/flags'), 'See all →')}</div>${flagged.length ? flagged.slice(0, 6).map(p => playerRow(p, 'flag', 'dashboard')).join('') : '<p class="empty">No one is outside her normal range this week.</p>'}${flagged.length > 6 ? `<div class="list-foot">${a(teamHref(team, '/flags'), `+ ${flagged.length - 6} more flagged`)}</div>` : ''}</section>
  <div class="stack">${weekCard(team)}
  <section><div class="section-head wrap"><div class="row wrap"><h2>Team trends</h2>${a(teamHref(team, '/trends'), 'View all →')}</div>${agentBtn('Ask about the team', `team:${team.id}`)}</div><div class="row between wrap" style="margin-bottom:16px">${windowToggle()}<span class="muted small">Team average, ${esc(winLabel())}</span></div><div class="trends-grid">${cards}</div><div style="margin-top:16px">${legend()}</div></section></div></div>`);
}

// ---------- "This week": follow-ups due, built from flags, plans, matches and syncing ----------
function weekItems(team) {
  const today = N_DAYS - 1, out = [], toReview = [], calls = {};
  // Walk players in concern order so names within each day match the Flagged players list (the final sort is stable).
  for (const p of team.players.filter(x => flags(x).length).sort(byConcern).concat(team.players.filter(x => !flags(x).length))) {
    const fl = flags(p);
    // (a) plan steps with a re-check / due date (overdue ones show under Today)
    for (const it of store.plans[p.id]?.items || []) if (it.due && !it.done) {
      const di = dayIndex(it.due);
      out.push({ day: Math.max(today, di), overdue: di < today, order: 1, kind: 'step', pid: p.id, id: it.id, text: `${p.first}: ${it.text}`, sub: [ownerLabel(it.owner), it.recheck].filter(Boolean).join(' · '), href: playerHref(p, '/plan', 'dashboard') });
    }
    // (b) flags nobody has reviewed yet
    // (b) unreviewed flags are shown in the Flagged players list, so they aren't repeated here
    // (c) availability call for the next match, for flagged players who are still active
    if (fl.length && p.status !== 'Out') { const mt = analysisFor(p)?.match; if (mt?.date) (calls[mt.status] ||= { tone: mt.tone, names: [], day: dayIndex(mt.date) }).names.push(p.first) }
    // (d) devices that haven't synced
    if (p.stale && !syncedIds.has(p.id)) out.push({ day: today, order: 3, kind: 'sync', text: `Retry ${p.first}’s wearable sync`, sub: `No data since ${shortDate(p.stale)}`, href: playerHref(p, '', 'dashboard') });
  }
  // (c) one line for the next match's availability calls instead of a row per player
  const callList = Object.entries(calls);
  if (callList.length) out.push({ day: callList[0][1].day, order: 2, kind: 'match', text: 'Send availability calls to the head coach', sub: callList.map(([st, c]) => `${st}: ${c.names.join(', ')}`).join(' · '), href: teamHref(team, '/flags') });
  if (toReview.length > 2) out.push({ day: today, order: 0, kind: 'review', text: `Review ${toReview.length} new flags`, sub: toReview.map(p => p.first).join(', '), href: teamHref(team, '/flags') });
  else for (const p of toReview) out.push({ day: today, order: 0, kind: 'review', text: `Review ${p.first}’s flag`, sub: flagShort(p, flags(p)[0]), href: playerHref(p, '/analysis') });
  return out.sort((x, y) => x.day - y.day || x.order - y.order);
}
function weekCard(team) {
  const items = weekItems(team), today = N_DAYS - 1;
  if (!items.length) return `<section class="card pad week"><h2>This week</h2><p class="muted small" style="margin-top:8px">Nothing due. New follow-ups appear here when you add steps from an Agent analysis.</p></section>`;
  const shown = ui.weekAll ? items : items.slice(0, 6);
  const label = di => di === today ? 'Today' : di === today + 1 ? 'Tomorrow' : fmtDate(dateAt(di), { weekday: 'long', month: 'short', day: 'numeric' });
  const icon = { review: '⚑', step: '', match: '⚽', sync: '⟳' };
  let html = '', lastDay = null;
  for (const it of shown) {
    if (it.day !== lastDay) { html += `<p class="upper week-day">${esc(label(it.day))}${dayType(it.day) === 'match' ? ' · Match day' : ''}</p>`; lastDay = it.day }
    const lead = it.kind === 'step' ? `<input type="checkbox" data-action="week-done" data-pid="${it.pid}" data-id="${it.id}" aria-label="Mark “${esc(it.text)}” done">` : `<span class="week-icon ${it.kind}" aria-hidden="true">${icon[it.kind]}</span>`;
    html += `<div class="week-item">${lead}<a href="${it.href}" class="grow"><span class="week-title"><strong class="small">${esc(it.text)}</strong>${it.overdue ? chip('Overdue', 'red') : ''}</span><span class="muted tiny">${esc(it.sub)}</span></a><span class="arrow" aria-hidden="true">→</span></div>`;
  }
  return `<section class="card pad week"><div class="section-head" style="margin-bottom:6px"><div class="row wrap"><h2>This week</h2>${chip(`${items.length} to do`, 'purple')}</div>${items.length > 6 ? btn(ui.weekAll ? 'Show less' : `Show all ${items.length}`, 'week-all', 'link small') : ''}</div><p class="muted small">Plan re-checks, the next match and data issues.</p>${html}</section>`;
}

// The person using the app is Grace, the S&C coach. Steps she owns read as 'You'.
const ownerLabel = o => !o ? '' : o === 'S&C coach' ? 'You (S&C coach)' : o.replace('S&C coach', 'you');
// ---------- Athlete side: what she shares, and a preview of what she sees ----------
const shareRow = (label, sources, on, extra = '') => `<div class="share-row"><span class="share-icon ${on ? 'on' : 'off'}" aria-hidden="true">${on ? '✓' : '–'}</span><div class="grow"><strong class="small">${label}</strong><p class="tiny muted">${sources}</p>${extra}</div>${chip(on ? 'Shared' : 'Not shared', on ? 'green' : '')}</div>`;
function athleteTab(p, notes) {
  const sh = p.sharing, req = store.shareRequests[p.id];
  const opened = N_DAYS - 1 - sh.lastOpened;
  const wellExtra = sh.wellness ? '' : `<p class="small" style="margin-top:8px">${esc(p.first)} hasn’t chosen to share overnight data from her own wearable, so sleep, HRV, resting heart rate and recovery are hidden for her and left out of team averages.</p><div style="margin-top:10px">${req ? `<span class="small muted">Request sent ${shortDate(req)}. Nothing changes unless she says yes.</span>` : btn(`Ask ${p.first} to share`, 'request-share', 'btn small secondary', `data-pid="${p.id}"`)}</div>`;
  const sharing = `<section class="card pad"><h2>Data sharing</h2><p class="muted small" style="margin:6px 0 14px">Athletes choose what they share in their own app and can stop anytime. Staff can ask, but can’t change these settings.</p>
    ${shareRow('Team equipment', `GPS vest, heart-rate strap, insole sensors, force plates, match records · team data agreement signed ${shortDate(sh.agreed)}`, true)}
    ${shareRow('Morning check-in', 'Readiness questions she answers before practice', true)}
    ${shareRow('Personal wearable', 'Sleep, HRV, resting heart rate and recovery from her own device', sh.wellness, wellExtra)}
    <p class="tiny muted" style="margin-top:14px">Last opened her athlete view ${opened === 0 ? 'today' : opened === 1 ? 'yesterday' : `${opened} days ago`}.</p></section>`;
  return `<div class="an-row">${sharing}${athletePreview(p, notes)}</div>`;
}
function athletePreview(p, notes) {
  const plan = getPlan(p), f = flags(p)[0];
  const status = { 'Full go': 'You’re cleared for full training today.', Modified: `Modified training today${p.statusReason ? `: ${p.statusReason.split(' · ')[0].toLowerCase()}` : ''}. Check in with the athletic trainer before practice.`, Out: `You’re out of training${p.statusReason ? ` (${p.statusReason.split(' · ')[0].toLowerCase()})` : ''}. Follow your rehab plan with the athletic trainer.` }[p.status];
  const steps = plan ? plan.items.filter(it => !it.done).slice(0, 4) : [];
  const msgs = notes.filter(n => n.shared).slice(0, 2);
  // Sharing only limits what staff see; she always sees her own data in her app.
  const keys = [...new Set([f?.key, 'distance', 'sleep'].filter(k => k && M[k].kind !== 'derived'))].slice(0, 2);
  const nums = keys.map(k => { const st = sharesKey(p, k) ? playerStat(p, k, 7) : stat(p.series[k], k, 7); return st.missing ? '' : `<div class="ath-num"><span class="tiny muted">${esc(M[k].name)} · last 7 days</span><strong>${esc(fmt(k, st.current))} <span class="tiny muted">${esc(M[k].unit)}</span></strong><span class="tiny muted">Your usual: ${esc(fmt(k, st.normal))}${sharesKey(p, k) ? '' : ' · only you can see this'}</span></div>` }).join('');
  return `<section class="card pad"><div class="section-head"><div><h2>What ${esc(p.first)} sees</h2><p class="muted small" style="margin-top:4px">Preview of her athlete view. Read-only.</p></div></div>
  <div class="ath-preview" aria-label="Preview of ${esc(p.first)}’s athlete view"><p class="upper">${esc(fmtDate(dateAt(N_DAYS - 1), { weekday: 'long', month: 'short', day: 'numeric' }))}</p><h3>Hi ${esc(p.first)}</h3><p class="small" style="margin:6px 0 14px">${esc(status)}</p>
  <p class="upper">Your plan this week</p>${steps.length ? `<ul class="ath-list">${steps.map(it => `<li>${esc(it.text)}</li>`).join('')}</ul>` : '<p class="small muted">No plan steps right now.</p>'}
  <p class="upper" style="margin-top:14px">From your staff</p>${msgs.length ? msgs.map(n => `<p class="small ath-msg"><strong>${esc(n.author.split(' · ')[0].replace(/ \(you\)$/, ''))}:</strong> ${esc(n.text)}</p>`).join('') : '<p class="small muted">No messages yet.</p>'}
  ${nums ? `<p class="upper" style="margin-top:14px">Your numbers</p><div class="ath-nums">${nums}</div>` : ''}</div>
  <p class="tiny muted" style="margin-top:12px">Athletes don’t see concern levels, Agent analyses, staff-only notes or teammates’ data. Tick “Share with ${esc(p.first)}” on a note to send it here.</p></section>`;
}
function lockedCard(p, key, href) {
  return `<a class="card trend-card locked" href="${href}"><span class="trend-top"><strong>${esc(M[key].name)}</strong><span class="arrow">→</span></span><p class="small" style="margin:14px 0 6px"><strong>Not shared by ${esc(p.first)}</strong></p><p class="tiny muted">This comes from her own wearable. She hasn’t chosen to share it with staff.</p></a>`;
}
// Accessible tabs: one tab stop, arrow keys / Home / End move between tabs (see the keydown handler).
function tabSet(id, label, tabs, cur, action) {
  return `<div class="tabbar" role="tablist" aria-label="${esc(label)}">${tabs.map(t => `<button type="button" role="tab" id="${id}-tab-${t[0]}" class="tab ${t === cur ? 'active' : ''}" aria-selected="${t === cur}" aria-controls="${id}-panel" tabindex="${t === cur ? 0 : -1}" data-action="${action}" data-value="${t[0]}">${esc(t[1])}</button>`).join('')}</div><div class="tab-panel" role="tabpanel" id="${id}-panel" aria-labelledby="${id}-tab-${cur[0]}" tabindex="0">${cur[2]}</div>`;
}
function playerRow(p, mode, from) {
  const mt = mode === 'flag' && from === 'dashboard' && flags(p).length ? analysisFor(p)?.match : null;
  const f = flags(p)[0];
  const sub = mode === 'flag' && f ? flagShort(p, f) : `#${p.number} · ${p.position}${p.statusReason ? ` · ${p.statusReason.split(' · ')[0]}` : ''}`;
  const chips = mode === 'flag' && f ? `${isReviewed(p) ? chip('Reviewed') : concernChips(p)} ${chip(f.category, 'purple')}` : `${f ? chip('Flagged', 'red') : ''} ${statusChip(p)}`;
  return `<a class="player-row" href="${playerHref(p, '', from)}"><span class="avatar ${f ? 'flagged' : ''}">${esc(initials(p.name))}</span><span class="player-info"><strong>${esc(p.name)}</strong><span class="muted small">${esc(sub)}</span>${mt ? `<span class="tiny row-match">Next match ${esc(fmtDate(mt.date, { weekday: 'short' }))}: <strong class="tone-text-${mt.tone === 'red' ? 'bad' : mt.tone === 'green' ? 'good' : 'watch'}">${esc(mt.status)}</strong></span>` : ''}</span><span class="row-chip">${chips}</span><span class="arrow" aria-hidden="true">→</span></a>`;
}

// ---------- pages: roster + flags ----------
function rosterPage(team, query) {
  if (query.status && ui.filter === 'All' && !ui._statusApplied) { ui.filter = query.status; ui._statusApplied = true }
  const q = ui.query.toLowerCase();
  const filters = ['All', 'Full go', 'Modified', 'Out', 'Flagged'];
  const match = (p, f) => f === 'All' || (f === 'Flagged' ? flags(p).length : p.status === f);
  let items = team.players.filter(p => match(p, ui.filter) && (!q || `${p.name} ${p.number} ${p.position}`.toLowerCase().includes(q)));
  const sorts = { 'Last name': (x, y) => x.last.localeCompare(y.last), 'First name': (x, y) => x.name.localeCompare(y.name), 'Jersey number': (x, y) => x.number - y.number, 'Status': (x, y) => ['Out', 'Modified', 'Full go'].indexOf(x.status) - ['Out', 'Modified', 'Full go'].indexOf(y.status) };
  items.sort(sorts[ui.sort]);
  return shell(team, `${back(teamHref(team), 'Team overview')}<div class="page-heading"><h1>Roster</h1><p class="muted">${esc(teamLabel(team))} · ${team.players.length} players</p></div>
  <div class="roster-tools"><input class="input grow" id="list-search" type="search" placeholder="Search by name, number or position…" value="${esc(ui.query)}" aria-label="Search roster"><label class="row small">Sort <select class="input" data-change="sort" aria-label="Sort players">${Object.keys(sorts).map(s => `<option ${ui.sort === s ? 'selected' : ''}>${s}</option>`).join('')}</select></label></div>
  <div class="filterbar">${filters.map(f => btn(`${f} · ${team.players.filter(p => match(p, f)).length}`, 'filter', `filter ${ui.filter === f ? 'active' : ''}`, `data-value="${f}" aria-pressed="${ui.filter === f}"`)).join('')}</div>
  <section class="card list-card" id="list">${items.length ? items.map(p => playerRow(p, 'roster', 'roster')).join('') : '<p class="empty">No players match. Try a different search or filter.</p>'}</section>`);
}

function flagsPage(team) {
  const cats = ['All', 'Injury', 'Workload', 'Recovery', 'Strength'];
  const flagged = team.players.filter(p => flags(p).length);
  const match = (p, c) => c === 'All' || flags(p)[0].category === c;
  let items = flagged.filter(p => match(p, ui.filter) && (ui.showReviewed || !isReviewed(p)));
  items.sort(byConcern);
  return shell(team, `${back(teamHref(team), 'Team overview')}<div class="section-head wrap"><div><h1>Flags</h1><p class="muted" style="margin-top:8px">${esc(teamLabel(team))} · ${flagged.length} players outside their normal range · ${esc(windowNote.replace('her', 'each athlete’s'))}</p></div>${agentBtn('Who should I check first?', `team:${team.id}`, 'Who should I check in with today?')}</div>
  <div class="filterbar">${cats.map(c => btn(`${c} · ${flagged.filter(p => match(p, c)).length}`, 'filter', `filter ${ui.filter === c ? 'active' : ''}`, `data-value="${c}" aria-pressed="${ui.filter === c}"`)).join('')}<label class="row small" style="margin-left:auto"><input type="checkbox" data-change="show-reviewed" ${ui.showReviewed ? 'checked' : ''}> Show reviewed</label></div>
  <section class="card list-card">${items.length ? items.map(p => playerRow(p, 'flag', 'flags')).join('') : '<p class="empty">No flags in this category.</p>'}</section>`);
}

// ---------- pages: trends ----------
function trendListPage(team, p) {
  const d = winDays(), cats = ['All', ...GROUPS, 'Flagged'];
  const flaggedKeys = p ? flags(p).map(f => f.key) : [];
  const statFor = k => p ? playerStat(p, k, d) : teamStat(team, k, d);
  const seriesFor = k => p ? seriesOf(p, k) : tSeries(team, k);
  const href = k => p ? playerHref(p, `/trends/${k}`, 'trends') : teamHref(team, `/trends/${k}`);
  const inCat = (m, c) => c === 'All' || c === m.group || (c === 'Flagged' && (p ? flaggedKeys.includes(m.key) : statFor(m.key).tone === 'bad'));
  const body = GROUPS.map(g => {
    const ms = METRICS.filter(m => m.group === g && inCat(m, ui.filter) && (p || m.key !== 'minutes'));
    return ms.length ? `<section class="trend-section"><h2 class="trend-name">${groupIcon(g)}${esc(g)}</h2><div class="grid4">${ms.map(m => trendCard(href(m.key), m.key, statFor(m.key), seriesFor(m.key), p)).join('')}</div></section>` : '';
  }).join('');
  return shell(team, `${p ? back(playerHref(p), p.name) : back(teamHref(team), 'Team overview')}<div class="page-heading"><h1>${p ? `${esc(p.first)}’s trends` : 'Team trends'}</h1><p class="muted">${p ? esc(p.name) : esc(teamLabel(team)) + ' · team averages'} · ${esc(winLabel())} vs. ${p ? 'her' : 'the team’s'} normal</p></div>
  <div class="row between wrap">${windowToggle()}${legend()}</div><div class="filterbar">${cats.map(c => btn(`${c} · ${METRICS.filter(m => inCat(m, c) && (p || m.key !== 'minutes')).length}`, 'filter', `filter ${ui.filter === c ? 'active' : ''}`, `data-value="${c}"`)).join('')}</div>${body || '<p class="empty card">Nothing in this category.</p>'}`);
}

function movement(p, days = winDays()) {
  const c = playerStat(p, 'balance', days).current; if (c == null) return null;
  const left = c >= 50, share = v => Math.round(left ? v : 100 - v);
  return { side: left ? 'left' : 'right', running: share(50 + (c - 50) * 0.5), cutting: share(50 + (c - 50) * 2.3), decel: share(50 + (c - 50) * 2.0) };
}

function trendDetailPage(team, p, key, from) {
  const m = M[key]; if (!m) return notFound(team);
  if (p && !sharesKey(p, key)) { const req = store.shareRequests[p.id]; return shell(team, `${back(playerHref(p), p.name)}<section class="card pad" style="max-width:720px"><span class="upper">${esc(m.group)}</span><h1 style="margin:8px 0">${esc(m.name)}</h1><p><strong>${esc(p.first)} hasn’t shared this.</strong></p><p class="muted" style="margin:8px 0 18px">${esc(m.name)} comes from her own wearable. Athletes choose whether staff can see overnight data like sleep and HRV, and they can change it anytime in their athlete view.</p><div class="row wrap">${req ? `<span class="small muted">Request sent ${shortDate(req)}.</span>` : btn(`Ask ${p.first} to share`, 'request-share', 'btn', `data-pid="${p.id}"`)}${a(playerHref(p), `Back to ${esc(p.first)}’s profile`, 'btn secondary')}</div></section>`) }
  const d = winDays(), s = p ? playerStat(p, key, d) : teamStat(team, key, d), series = p ? seriesOf(p, key) : tSeries(team, key);
  const ts = p ? teamStat(team, key, d) : null;
  const plan = p && getPlan(p);
  const markers = plan?.started && dayIndex(plan.started) > 0 ? [{ i: dayIndex(plan.started), label: `${plan.title} started` }] : [];
  if (p?.statusSince && dayIndex(p.statusSince) >= N_DAYS - d) markers.push({ i: dayIndex(p.statusSince), label: p.status === 'Out' ? 'Out' : 'Modified' });
  const backTo = !p ? back(teamHref(team, '/trends'), 'Team trends') : from === 'analysis' ? back(playerHref(p, '/analysis'), 'Agent analysis') : from === 'player' ? back(playerHref(p), p.name) : back(playerHref(p, '/trends'), `${p.first}’s trends`);
  const flagged = p && flags(p).some(f => f.key === key);
  const mv = p && key === 'balance' ? movement(p) : null;
  const who = p ? 'Her' : 'Team';
  const cards = [[`${winLabel()[0].toUpperCase()}${winLabel().slice(1)}`, `${fmt(key, s.current)} <small>${esc(m.unit)}</small>`], [`${who} normal`, `${fmt(key, s.normal)} <small>${key === 'acwr' ? 'safe range 0.8–1.3×' : key === 'balance' ? `range ${Math.round(s.normal - s.spread)}–${Math.round(s.normal + s.spread)}% on left` : `range ${fmt(key, s.normal - s.spread)}–${fmt(key, s.normal + s.spread)}`}</small>`], ['Change', chip(s.text, TONE[s.tone])]];
  if (p && ts) cards.push(['Team average', `${fmt(key, ts.current)} <small>${esc(m.unit)}</small>`]);
  const ctxStr = p ? `player:${p.teamId}:${p.id}` : `team:${team.id}`;
  const asks = p ? [flagged ? 'Why is she flagged?' : 'How is she trending?', `Compare her ${lname(key)} to the team`, 'What should I change this week?'] : [`Tell me about team ${lname(key)}`, 'Who should I check in with today?', 'Whose devices haven’t synced?'];
  const readCard = `<section class="card pad agent-read" style="margin-top:20px"><div class="upper agent-up">✦ Agent’s read</div><p class="read-text">${trendRead(team, p, key, s, d)}</p><div class="chat-actions"><span class="small muted">Ask the Agent:</span>${asks.map(q => btn(esc(q), 'chat', 'chip-btn', `data-ctx="${ctxStr}" data-q="${esc(q)}"`)).join('')}</div><div class="row wrap read-tools">${btn('Copy summary', 'copy-trend', 'btn small secondary')}${btn('Download data (CSV)', 'export-trend', 'btn small secondary')}<span class="tiny muted">To share with other staff.</span></div></section>`;
  // Related trends: the metrics the Agent reads together with this one, then the rest of its category.
  const relKeys = (RELATED[familyOf(key)] || []).concat(METRICS.filter(x => x.group === m.group).map(x => x.key)).filter((k, i, arr) => k !== key && arr.indexOf(k) === i && (p || k !== 'minutes')).slice(0, 4);
  const related = relKeys.length ? `<section class="trend-section"><h2>Related trends</h2><p class="muted small">Look at these with ${esc(lname(key))} to see what may be driving it. ${esc(winLabel()[0].toUpperCase() + winLabel().slice(1))}.</p><div class="grid4">${relKeys.map(k => trendCard(p ? playerHref(p, `/trends/${k}`, from || 'trends') : teamHref(team, `/trends/${k}`), k, p ? playerStat(p, k, d) : teamStat(team, k, d), p ? seriesOf(p, k) : tSeries(team, k), p)).join('')}</div></section>` : '';
  return shell(team, `${backTo}<div class="section-head wrap"><div><div class="row wrap"><h1>${p ? '' : 'Team '}${esc(m.name)}</h1>${flagged ? chip('Flagged', 'red') : ''}</div><p class="muted" style="margin-top:8px">${p ? esc(p.name) : esc(teamLabel(team)) + ' · team average'} · ${esc(m.source)}</p></div>${p ? agentBtn(`Ask about ${p.first}’s ${m.name.toLowerCase()}`, `player:${p.teamId}:${p.id}`, `Tell me about her ${m.name.toLowerCase()}`) : agentBtn('Ask about this trend', `team:${team.id}`, `Tell me about team ${m.name.toLowerCase()}`)}</div>
  <div class="row between wrap" style="margin-bottom:20px">${windowToggle()}<span class="muted small">${esc(winLabel())} vs. ${p ? 'her' : 'team'} normal (${shortDate(SEASON_START)} – ${shortDate(dateAt(NORMAL_DAYS - 1))})</span></div>
  <div class="grid4">${cards.map(([l, v]) => `<div class="card metric"><span class="muted small">${esc(l)}</span><strong>${v}</strong></div>`).join('')}</div>
  <section class="card pad" style="margin-top:20px"><div class="section-head wrap"><h2>${esc(m.name)} · ${esc(winLabel())}</h2><div class="legend"><span><i class="line" style="border-color:${TONE_COLOR[s.tone]}"></i>${p ? esc(p.first) : 'Team average'}</span>${p ? '<span><i class="line gray"></i>Team average</span>' : ''}<span><i class="swatch"></i>${p ? 'Her' : 'Team'} normal range</span>${markers.length ? '<span><i class="line purple"></i>Events</span>' : ''}</div></div>${chart(series, key, { days: m.kind === 'test' ? Math.max(d, 42) : d, normal: s.normal, spread: s.spread, tone: s.tone, large: true, markers, compare: p ? tSeries(team, key) : null })}<p class="muted small" style="margin-top:8px">Hover over the chart to see each day’s value.</p></section>
  ${mv ? `<section class="card pad" style="margin-top:20px"><h2>Share of load on ${her} ${mv.side} leg, by movement</h2><p class="muted small" style="margin:6px 0 16px">${esc(winLabel())}. 50% means both legs share the work evenly.</p>${[['Running', mv.running], ['Cutting', mv.cutting], ['Decelerating', mv.decel]].map(([l, v]) => `<div class="zone"><span>${l}</span><span class="bar"><span style="width:${v}%;background:${v >= 60 ? '#db3d3d' : v >= 55 ? '#f0a020' : '#2663eb'}"></span><i class="mid"></i></span><strong>${v}%</strong></div>`).join('')}</section>` : ''}
  ${readCard}
  <section class="card pad" style="margin-top:20px"><h2>About this metric</h2><p class="muted" style="margin-top:12px">${esc(m.about)}</p><p class="small muted" style="margin-top:10px"><strong>Source:</strong> ${esc(m.source)}${m.flag ? ` · <strong>Flag rule:</strong> ${esc(flagRule(m))}` : ''}</p></section>
  ${related}`);
}
/** One plain-language read of a trend, built from the same numbers as the tiles above it. */
function trendRead(team, p, key, s, d) {
  const m = M[key], val = v => esc(key === 'balance' ? `${fmt(key, v)} left / right` : key === 'imbalance' ? `${fmt(key, v)}%` : key === 'acwr' ? fmt(key, v) : `${fmt(key, v)} ${m.unit}`);
  if (s.missing) return p ? `There is no ${esc(lname(key))} data for ${esc(p.first)} in this period.` : 'There is no data for this metric in this period.';
  let html = `${p ? `${esc(p.first)}’s ${esc(lname(key))}` : `Team ${esc(lname(key))}`} is <strong>${val(s.current)}</strong> over the ${esc(winLabel())}. ${p ? 'Her' : 'The team’s'} normal is ${val(s.normal)} (${esc(s.text.toLowerCase())}). `;
  if (p) {
    html += flags(p).some(f => f.key === key) ? `This is one of her active flags. <a class="link" href="${playerHref(p, '/analysis')}">Open the Agent analysis →</a>` : s.tone === 'watch' ? 'It is moving toward the edge of her normal range, but it is not flagged.' : 'It is inside her normal range.';
  } else {
    const outl = team.players.filter(x => sharesKey(x, key) && playerStat(x, key, d).tone === 'bad');
    html += outl.length ? `${outl.length} player${outl.length === 1 ? ' is' : 's are'} outside their own normal on this metric: ${outl.slice(0, 6).map(x => `<a class="link" href="${playerHref(x, `/trends/${key}`)}">${esc(x.name)}</a>`).join(', ')}${outl.length > 6 ? ` and ${outl.length - 6} more` : ''}.` : 'No player is outside her own normal on this metric.';
    if (WELLNESS_KEYS.includes(key)) html += ` ${team.players.filter(x => x.sharing?.wellness).length} of ${team.players.length} players share this data.`;
  }
  return html;
}
const flagRule = m => m.key === 'acwr' ? `above ${m.flag.above}× or below ${m.flag.below}×` : m.flag.pts ? `${m.risk === 'both' ? 'moves' : m.risk === 'up' ? 'rises' : 'drops'} ${m.flag.pts}+ points from her normal${m.flag.abs ? ` or goes above ${m.flag.abs}%` : ''}` : `${m.risk === 'up' ? 'rises' : 'drops'} ${m.flag.pct}%+ from her normal, averaged over the last ${FLAG_WINDOW} days`;

// ---------- plans ----------
function planTitleFor(p) { const c = flags(p)[0]?.category; return c === 'Recovery' ? 'Recovery plan' : c === 'Workload' ? 'Load plan' : c ? 'Strength plan' : 'Training plan' }
function getPlan(p) {
  if (store.plans[p.id]) return store.plans[p.id];
  if (!p.plan) return null;
  const s = p.plan;
  return { title: s.title, goal: s.goal, started: s.started, done: s.done, total: s.total, items: s.items.map(([text, detail], i) => ({ id: `seed${i}`, text, detail, source: 'S&C coach', owner: 'S&C coach', added: s.started, done: false })) };
}
function ensurePlan(p) { if (!store.plans[p.id]) store.plans[p.id] = getPlan(p) || { title: planTitleFor(p), goal: '', started: TODAY.toISOString(), done: 0, total: 6, items: [] }; return store.plans[p.id] }
const planName = (p, plan = getPlan(p)) => `${p.first}’s ${(plan?.title || planTitleFor(p)).toLowerCase()}`;

// Agent analysis lives in agent.js

function stepInPlan(p, step) { const plan = getPlan(p); return plan?.items.find(it => it.stepId === step.id || it.text === step.text) }

// ---------- pages: player ----------
function playerPage(team, p, from, tab) {
  if (tab && !ui.pTab) ui.pTab = tab;
  const fl = flags(p), f = fl[0], plan = getPlan(p), rev = store.reviewed[p.id];
  const backs = { roster: [teamHref(team, '/roster'), 'Roster'], flags: [teamHref(team, '/flags'), 'Flags'], search: [teamHref(team), 'Team overview'], dashboard: [teamHref(team), 'Team overview'], analysis: [playerHref(p, '/analysis'), 'Agent analysis'] };
  const [bh, bl] = backs[from] || backs.dashboard;
  const stale = p.stale && !syncedIds.has(p.id);
  const d = winDays();
  const keys = [...new Set(fl.map(x => x.key).concat(['distance', 'load', 'balance', 'sleep', 'hrv', 'readiness']))].slice(0, 6);
  const notes = (store.notes[p.id] || []).concat(p.seedNotes.map(([author, date, text]) => ({ author, date, text, seed: true })));
  let li = lastDataDay(p); while (li > 0 && p.series.load[li] == null) li--;
  const lastLoad = p.series.load[li];
  const zones = lastLoad != null ? p.zones(li) : null;
  const flagCard = f ? (() => { const h = flagHeadline(p, f); const reviewed = rev?.key === f.key; return `<section class="card pad priority ${reviewed ? 'reviewed' : ''}"><div class="row between wrap"><span class="upper">${concernOf(p).level} concern · ${esc(f.category)} flag</span>${reviewed ? chip(`Reviewed ${shortDate(rev.at)}`) : f.since ? `<span class="small muted">Flagged since ${shortDate(f.since)}</span>` : ''}</div><h2 style="margin:12px 0 6px">${esc(h.title)}</h2><p class="muted">${esc(h.sub)}</p><p class="small muted" style="margin-top:6px">${esc(windowNote)}</p>${fl.length > 1 ? `<p class="small" style="margin-top:12px">Also outside her normal: ${fl.slice(1).map(x => a(playerHref(p, `/trends/${x.key}`, 'player'), esc(flagShort(p, x)), 'chip red linkchip')).join(' ')}</p>` : ''}<div class="row wrap" style="margin-top:18px">${a(playerHref(p, '/analysis'), 'Analyze this flag →', 'btn')}${reviewed ? btn('Undo review', 'unreview', 'btn secondary', `data-pid="${p.id}"`) : btn('Mark as reviewed', 'review', 'btn secondary', `data-pid="${p.id}"`)}</div></section>` })()
    : `<section class="card pad ok-card"><span class="upper">No active flags</span><h2 style="margin:12px 0 6px">All of ${esc(p.first)}’s metrics are within her normal range</h2><p class="muted small">${esc(windowNote)}</p></section>`;
  const planCard = plan ? `<section class="card pad"><div class="section-head"><div><h2>${esc(planName(p, plan))}</h2><p class="muted small">${plan.items.length} step${plan.items.length === 1 ? '' : 's'} · started ${shortDate(plan.started)}</p></div>${a(playerHref(p, '/plan', 'player'), 'View plan →')}</div><div class="row"><div class="progress"><span style="width:${Math.min(100, plan.done / plan.total * 100)}%"></span></div><strong class="small">${plan.done} of ${plan.total} sessions</strong></div><ul class="plan-preview">${plan.items.slice(0, 3).map(it => `<li class="${it.done ? 'done' : ''}">${esc(it.text)}</li>`).join('')}</ul>${plan.items.length > 3 ? `<p class="small muted">+ ${plan.items.length - 3} more</p>` : ''}</section>`
    : `<section class="card pad"><h2>No active plan</h2><p class="muted small" style="margin:6px 0 16px">Start a plan to track what you change for ${esc(p.first)}.</p>${a(playerHref(p, '/plan', 'player'), `Start ${esc(planName(p).replace(/^.*’s /, 'a '))} →`, 'btn secondary')}</section>`;
  const tabs = [['trends', 'Trends', `<section><div class="row between wrap" style="margin-bottom:14px">${windowToggle()}${a(playerHref(p, '/trends'), 'View all trends →')}</div><div class="trends-grid">${keys.map(k => trendCard(playerHref(p, `/trends/${k}`, 'player'), k, playerStat(p, k, d), seriesOf(p, k), p)).join('')}</div></section>`], ['session', 'Last session', `<section class="card pad"><div class="section-head"><h2>Last session</h2><span class="muted small">${lastLoad != null ? `${fmtDate(dateAt(li), { weekday: 'short', month: 'short', day: 'numeric' })} · ${dayType(li) === 'match' ? 'Match' : dayType(li) === 'light' ? 'Light training' : 'Training'}` : ''}</span></div>${zones ? `<p class="upper" style="margin-bottom:10px">Time in heart-rate zones</p>${['Z1 Recovery', 'Z2 Easy', 'Z3 Moderate', 'Z4 Hard', 'Z5 Max'].map((z, i) => `<div class="zone"><span class="muted small">${z}</span><span class="bar"><span style="width:${zones[i] / Math.max(...zones) * 100}%;${i >= 3 ? 'background:#db7a3d' : ''}"></span></span><strong class="small">${zones[i]} min</strong></div>`).join('')}<div class="team-details"><span>Distance <strong>${fmt('distance', p.series.distance[li])} mi</strong></span><span>High-speed running <strong>${fmt('hsr', p.series.hsr[li])} yd</strong></span><span>Sprints <strong>${fmt('sprints', p.series.sprints[li])}</strong></span><span>Left / right <strong>${fmt('balance', p.series.balance[li])}</strong></span>${p.series.minutes[li] != null ? `<span>Minutes <strong>${p.series.minutes[li]}</strong></span>` : ''}</div>` : `<p class="muted">${p.status === 'Out' ? `No sessions since ${shortDate(p.statusSince)}. She is out: ${esc(p.statusReason)}.` : 'No recent session data.'}</p>`}</section>`], ['notes', `Notes (${notes.length})`, `<section class="card pad notes"><div class="section-head"><h2>Notes</h2>${btn('+ Add note', 'add-note')}</div>${ui.editingNote ? `<form id="note-form" class="note-form"><input class="input" name="note" placeholder="Write a note for the staff…" aria-label="Write a note" required maxlength="400"><label class="small row" style="gap:6px;flex-basis:100%"><input type="checkbox" name="share"> Share with ${esc(p.first)} (shows in her athlete view)</label><button class="btn">Save</button>${btn('Cancel', 'cancel-note', 'btn secondary')}</form>` : ''}${notes.length ? notes.map((n, i) => `<div class="note"><div class="row between"><strong class="small">${esc(n.author)} · ${shortDate(n.date)}${n.shared ? ` ${chip(`Shared with ${p.first}`, 'blue')}` : ''}</strong>${n.seed ? '' : btn('Delete', 'delete-note', 'link small danger', `data-i="${i}"`)}</div><p class="muted">${esc(n.text)}</p></div>`).join('') : '<p class="muted small">No notes yet.</p>'}</section>`], ['athlete', 'Sharing & athlete view', athleteTab(p, notes)]];
  const cur = tabs.find(t => t[0] === ui.pTab) || tabs[0];
  return shell(team, `${back(bh, bl)}${stale ? `<div class="warn"><span>⚠ <strong>${esc(p.first)}’s wearable hasn’t synced since ${shortDate(p.stale)}.</strong> Her last ${N_DAYS - 1 - dayIndex(p.stale)} days of data are missing, so trends below may be out of date.</span><span class="row">${btn('Retry sync', 'sync', 'btn small', `data-pid="${p.id}"`)}${btn('Continue with last data', 'dismiss-warn', 'btn small secondary')}</span></div>` : ''}
  <div class="section-head wrap"><div class="row"><span class="avatar big ${f ? 'flagged' : ''}">${esc(initials(p.name))}</span><div><h1>${esc(p.name)}</h1><p class="muted">#${p.number} · ${esc(p.position)} · ${esc(p.year)} · ${esc(teamLabel(team))}</p><div class="row wrap" style="margin-top:8px;gap:8px">${statusChip(p)}${p.statusReason ? `<span class="small muted">${esc(p.statusReason)} · since ${shortDate(p.statusSince)}</span>` : ''}</div></div></div>${agentBtn(`Ask about ${p.first}`, `player:${p.teamId}:${p.id}`)}</div>
  <div class="an-row">${flagCard}${planCard}</div>${tabSet('pl', `${p.first}’s data`, tabs, cur, 'p-tab')}`);
}

function analysisPage(team, p) {
  const an = analysisFor(p);
  if (!an) return shell(team, `${back(playerHref(p), p.name)}<section class="card pad"><h1>No active flag</h1><p class="muted" style="margin-top:10px">${esc(p.first)} has no metrics outside her normal range, so there’s nothing for the Agent to analyze right now.</p></section>`);
  const h = an.headline || flagHeadline(p, an.flag), plan = getPlan(p), dismissed = store.dismissed[p.id] || [];
  const pTitle = plan?.title || planTitleFor(p);
  const trendHref = k => playerHref(p, `/trends/${k}`, 'analysis');
  const g = an.glance || {}, risk = an.risk || { level: 'Moderate', text: '' };
  const riskColor = { High: 'red', Elevated: 'amber', Moderate: '' }[risk.level] ?? '';
  // Plain words instead of arrows: an up-arrow could be misread as 'the number went up'.
  const dir = { worse: ['Getting worse', 'tone-text-bad'], better: ['Improving', 'tone-text-good'], steady: ['Holding steady', ''] }[g.trend] || ['Holding steady', ''];
  const likeColor = { Likely: 'red', Possible: 'amber', Unlikely: '' };
  const mt = an.match || { status: '—', tone: '', text: '' };
  const tl = an.timeline, tlStat = tl ? playerStat(p, tl.key, FLAG_WINDOW) : null;
  const timelineCard = tl ? `<section class="card pad"><div class="section-head wrap"><h2>How it developed</h2>${a(trendHref(tl.key), 'See the full trend →', 'link small')}</div><p class="muted small" style="margin:-10px 0 8px">${esc(M[tl.key].name)} · last ${tl.days || 42} days · shaded band is her normal range</p>
    ${chart(seriesOf(p, tl.key), tl.key, { days: tl.days || 42, large: true, W: 1200, H: 300, normal: tlStat.normal, spread: tlStat.spread, tone: an.flag.tone, markers: tl.events.map(e => ({ i: e.i, n: e.n, label: e.title })) })}
    <ol class="events">${tl.events.map(e => `<li><span class="num">${e.n}</span><div><span class="small muted">${esc(shortDate(e.date))}</span><strong>${esc(e.title)}</strong>${e.detail ? `<p class="muted small">${esc(e.detail)}</p>` : ''}</div></li>`).join('')}</ol></section>` : '';
  const mattersCard = `<div class="matters"><h3>Why it matters</h3><p class="muted" style="margin-top:8px">${esc(an.matters || '')}</p>${an.watch?.length ? `<p class="upper" style="margin:18px 0 8px">Escalate if</p><ul class="watch">${an.watch.map(w => `<li><span aria-hidden="true">⚠</span>${esc(w)}</li>`).join('')}</ul>` : ''}<p class="tiny muted" style="margin-top:12px">Escalation thresholds are suggestions; follow your medical staff’s protocol.</p></div>`;
  const askCard = an.ask?.length ? `<section class="card pad ask-card"><h2>What the data can’t tell you</h2><p class="muted small" style="margin-top:6px">Wearables don’t measure pain or how hard training feels. Ask ${esc(p.first)} before you change her plan:</p><ol class="ask-list">${an.ask.map(q => `<li>${esc(q)}</li>`).join('')}</ol><form id="checkin-form" class="stack" style="gap:8px;margin-top:14px"><label class="small"><strong>Log her answers</strong><textarea class="input" name="text" rows="3" placeholder="e.g. Right hamstring 2/10 when sprinting, left hip a bit sore after Saturday." required></textarea></label><div><button class="btn small">Save as a note</button></div></form></section>` : '';
  const compareCard = `<section class="card pad"><h2>Compared with her normal and the team</h2><p class="muted small" style="margin-top:6px">Last ${FLAG_WINDOW} days. Mini charts show the last 28 days.</p><div class="table-scroll"><table class="compare"><thead><tr><th>Metric</th><th>Last ${FLAG_WINDOW} days</th><th>Normal</th><th>Team</th><th>Change</th><th class="spark-col">28 days</th></tr></thead><tbody>${(an.related || []).filter(k => M[k]).map(k => { const s = playerStat(p, k, FLAG_WINDOW), ts = teamStat(team, k, FLAG_WINDOW); return `<tr><td>${a(trendHref(k), esc(M[k].name), 'link small')}</td><td><strong>${esc(fmt(k, s.current))}</strong><span class="tiny muted unit">${esc(M[k].unit)}</span></td><td>${esc(fmt(k, s.normal))}</td><td>${esc(fmt(k, ts.current))}</td><td>${chip(s.text.replace(' vs. normal', '').replace(/ · (within|above|below) 0\.8–1\.3/, (m, w) => w === 'within' ? ' · OK' : ` · ${w}`).replace('Steady', 'Steady'), TONE[s.tone])}</td><td class="spark-col">${chart(seriesOf(p, k), k, { days: 28, normal: s.normal, spread: s.spread, tone: s.tone, H: 40 }).replace(/<div class="chart-labels"[\s\S]*$/, '')}</td></tr>` }).join('')}</tbody></table></div></section>`;
  const feedbackCard = `<section class="card pad"><p class="small"><strong>Based on:</strong> <span class="muted">${esc(an.dataUsed || '')}</span></p><div class="feedback">${ui.feedbackOpen ? `<form id="feedback-form" class="stack" style="gap:10px"><label class="small"><strong>What’s off about this analysis?</strong><textarea class="input" name="text" rows="3" placeholder="e.g. Her hamstring was cleared last week; the imbalance is from a new boot." required></textarea></label><div class="row"><button class="btn small">Send feedback</button>${btn('Cancel', 'feedback-cancel', 'btn small secondary')}</div></form>` : `<span class="small muted">Generated ${esc(fmtDate(TODAY))}, 7:15 AM. Was this right?</span><span class="row">${btn('👍 Helpful', 'feedback-yes', 'btn small secondary')}${btn('Something’s off', 'feedback-no', 'btn small secondary')}</span>`}</div></section>`;
  const first = esc(p.first), ctxStr = `player:${p.teamId}:${p.id}`;
  // --- Agent's take: one conclusion, the flagged number and how sure the Agent is ---
  const fs = playerStat(p, an.flag.key, FLAG_WINDOW), fside = an.flag.key === 'balance' ? (fs.current >= 50 ? 'left' : 'right') : null;
  const flagTile = `<div class="flag-tile"><div class="row wrap" style="gap:6px">${chip(`${risk.level} concern`, riskColor)}${chip(an.flag.category, 'purple')}</div><strong class="flag-num">${esc(valText(an.flag.key, fs.current, fside))}</strong><p class="small">${fside ? `of her load is on her ${fside} leg` : esc(M[an.flag.key].name)}</p><p class="tiny muted">Her normal: ${esc(valText(an.flag.key, fs.normal, fside))} · last ${FLAG_WINDOW} days${g.started ? ` · flagged ${esc(shortDate(g.started))}` : ''}</p>${a(trendHref(an.flag.key), 'See the data →', 'link small')}</div>`;
  const take = `<section class="card take"><div class="take-main"><div class="upper agent-up">✦ Agent’s take</div><h2>${esc(an.summary)}</h2><p class="muted">${esc(an.detail)}</p>
    <dl class="take-meta"><div><dt>Direction</dt><dd><strong class="${dir[1]}">${dir[0]}</strong> <span class="muted">${esc((g.trendText || '').replace(/^[^:]*:\s*/, '').replace(/^Holding steady at /, ''))}</span></dd></div><div><dt>Confidence</dt><dd><strong>${esc(g.confidence || '—')}</strong> <span class="muted">${esc(g.confidenceWhy || '')}</span></dd></div></dl>
    ${an.also?.length ? `<p class="small" style="margin-top:14px">Also outside her normal: ${an.also.map(x => a(trendHref(x.key), esc(flagShort(p, x)), 'chip red linkchip')).join(' ')}</p>` : ''}</div>${flagTile}</section>`;
  // --- Why this was flagged: the three explanations the Agent ranks highest, each with its number and its data ---
  const causes = an.causes || [], topCauses = causes.slice(0, 3), otherCauses = causes.slice(3);
  const mv = an.family === 'balance' ? movement(p, FLAG_WINDOW) : null;
  const causeViz = (c, i) => {
    if (!c.key || !M[c.key]) return '';
    const s = playerStat(p, c.key, FLAG_WINDOW); if (s.missing) return '';
    const side = c.key === 'balance' ? (s.current >= 50 ? 'left' : 'right') : null;
    const tone = c.likelihood === 'Unlikely' ? '' : s.tone === 'bad' ? 'tone-text-bad' : s.tone === 'watch' ? 'tone-text-watch' : '';
    let html = `<p class="why-num"><strong class="${tone}">${esc(valText(c.key, s.current, side))}</strong><span class="small muted">${side ? `on her ${side} leg · ` : ''}her normal ${esc(valText(c.key, s.normal, side))}</span></p>`;
    if (c.key === 'acwr') { const pos = v => Math.max(0, Math.min(100, (v - 0.4) / 1.6 * 100)); html += `<div class="range" role="img" aria-label="Workload ratio ${s.current.toFixed(2)}. Safe range 0.8 to 1.3."><span class="safe" style="left:${pos(0.8)}%;width:${pos(1.3) - pos(0.8)}%"></span><i style="left:${pos(s.current)}%;background:${s.current > 1.3 || s.current < 0.8 ? '#db3d3d' : '#17995c'}"></i></div><p class="tiny muted">Green band = usual safe range, 0.8–1.3×</p>` }
    if (c.key === 'balance' && mv && i === 0) html += `<div class="why-bars">${[['Running', mv.running], ['Cutting', mv.cutting], ['Decelerating', mv.decel]].map(([l, v]) => `<div class="zone"><span class="small">${l}</span><span class="bar"><span style="width:${v}%;background:${v >= 60 ? '#db3d3d' : v >= 55 ? '#f0a020' : '#2663eb'}"></span><i class="mid"></i></span><strong class="small">${v}%</strong></div>`).join('')}<p class="tiny muted">Share of load on her ${mv.side} leg by movement. The white line is 50%.</p></div>`;
    return html;
  };
  const whyCards = `<section class="why"><div class="section-head wrap" style="margin:28px 0 12px"><div><h2>Why this was flagged</h2><p class="muted small" style="margin-top:4px">Possible causes the Agent checked against her data. They are possibilities, not a diagnosis. Open the data before you act.</p></div></div><div class="why-grid">${topCauses.map((c, i) => `<article class="card why-card ${c.likelihood === 'Unlikely' ? 'unlikely' : ''}"><div class="row between wrap" style="gap:6px">${chip(c.likelihood, likeColor[c.likelihood])}${c.key && M[c.key] ? `<span class="upper">${esc(M[c.key].name)}</span>` : ''}</div><h3>${esc(c.title)}</h3>${causeViz(c, i)}<p class="muted small">${esc(c.evidence)}</p>${c.key && M[c.key] ? a(trendHref(c.key), `See the data: ${esc(M[c.key].name)} →`, 'see') : ''}</article>`).join('')}</div></section>`;
  const otherCard = otherCauses.length ? `<section class="card pad"><h2>Other causes checked</h2><p class="muted small" style="margin-top:6px">Shown so you can see what the Agent ruled out and why.</p>${otherCauses.map(c => `<div class="cause ${c.likelihood === 'Unlikely' ? 'unlikely' : ''}"><div class="cause-chip">${chip(c.likelihood, likeColor[c.likelihood])}</div><div><strong>${esc(c.title)}</strong><p class="muted small" style="margin-top:4px">${esc(c.evidence)}</p>${c.key && M[c.key] ? a(trendHref(c.key), `See the data: ${esc(M[c.key].name)} →`, 'link small') : ''}</div></div>`).join('')}</section>` : '';
  // --- One conversation with the Agent, on the page, already about this athlete ---
  const thread = ui.chat.threads[`p:${p.id}`] || [];
  const sugg = ['Why is she flagged?', 'What should I change this week?', 'How is her plan going?', 'Compare her to the team'];
  const chatCard = `<section class="card pad chat-inline" id="agent-chat"><div class="row"><span class="agent-star" aria-hidden="true">✦</span><div><h2>Chat with the Agent</h2><p class="muted small">Ask about ${first}’s flag, her numbers, or what to change next. It already knows you are looking at ${first}.</p></div></div>
    <div class="chat-thread" id="inline-thread" aria-live="polite"><div class="chat-msg agent-msg">I flagged ${first} for this: ${esc(h.title.charAt(0).toLowerCase() + h.title.slice(1))}. Ask me about any number on this page, her plan, or how she compares with the team.</div>${thread.map(m => m.role === 'user' ? `<div class="chat-msg user-msg">${esc(m.text)}</div>` : `<div class="chat-msg agent-msg">${m.html}</div>`).join('')}</div>
    <div class="chat-actions"><span class="small muted">Try asking:</span>${sugg.map(s => btn(esc(s), 'suggest', 'chip-btn', `data-value="${esc(s)}" data-ctx="${ctxStr}" data-inline="1"`)).join('')}</div>
    <form class="row" id="inline-chat-form" data-ctx="${ctxStr}" style="margin-top:14px"><input class="input grow" name="message" placeholder="Ask the Agent about ${first}…" aria-label="Message the Agent about ${first}" autocomplete="off"><button class="btn agent" aria-label="Send">↑</button></form><p class="tiny muted" style="margin-top:8px">Demo agent: answers are built from the sample data with simple rules, not a live AI model.</p></section>`;
  // --- Plan column: recommended steps, what already limits her, and the next check-in ---
  const open = an.steps.filter(s => !stepInPlan(p, s) && !dismissed.includes(s.id));
  const stepsCard = `<section class="card pad plan-col-card"><h2>Plan for ${first}</h2><p class="muted small" style="margin-top:6px">${an.steps.length} steps recommended by the Agent. Adding a step puts it in <strong>${esc(planName(p))}</strong>${plan ? '' : ' (we’ll start the plan for you)'}. You can edit or remove it there.</p>${an.steps.map((s, i) => { const added = stepInPlan(p, s), dis = dismissed.includes(s.id); return dis ? `<div class="step dismissed"><span class="muted small">Dismissed: ${esc(s.text)}</span>${btn('Restore', 'restore-step', 'link small', `data-step="${s.id}"`)}</div>` : `<div class="step"><span class="step-num" aria-hidden="true">${i + 1}</span><div class="step-body"><strong>${esc(s.text)}</strong><p class="muted small" style="margin-top:4px">${esc(s.detail)}</p>${s.why ? `<details class="step-why small"><summary>Why this helps</summary><p>${esc(s.why)}</p></details>` : ''}<div class="row wrap plan-meta">${s.owner ? chip(`Owner: ${ownerLabel(s.owner)}`) : ''}${s.recheck ? chip(`↻ ${s.recheck}`, 'purple') : ''}</div><div class="step-actions">${added ? `${chip('Added ✓', 'green')} ${a(playerHref(p, '/plan', 'analysis'), 'View plan', 'link small')}` : `${btn(`Add to ${esc(pTitle.toLowerCase())}`, 'add-step', 'btn small', `data-step="${s.id}" aria-label="Add to ${esc(pTitle.toLowerCase())}: ${esc(s.text)}"`)}${btn('Dismiss', 'dismiss-step', 'link small muted', `data-step="${s.id}" aria-label="Dismiss: ${esc(s.text)}"`)}`}</div></div></div>` }).join('')}
    <div class="plan-col-foot">${open.length > 1 ? btn(`Add all ${open.length} to ${esc(pTitle.toLowerCase())}`, 'add-all-steps', 'btn agent full') : ''}${a(playerHref(p, '/plan', 'analysis'), plan ? `View ${esc(planName(p))} →` : 'Start a plan without these steps →', 'link small')}</div></section>`;
  // Restrictions stay visible where the decision is made (they used to live only on the player page).
  const notes = (store.notes[p.id] || []).concat(p.seedNotes.map(([author, date, text]) => ({ author, date, text })));
  const restrictCard = `<section class="card pad restrict"><div class="row between wrap"><h3>Current restrictions</h3>${statusChip(p)}</div>${p.statusReason ? `<p class="small" style="margin-top:8px"><strong>${esc(p.statusReason)}</strong><span class="muted"> · since ${esc(shortDate(p.statusSince))}</span></p>` : `<p class="small muted" style="margin-top:8px">No restrictions on file.</p>`}${notes.slice(0, 2).map(n => `<div class="restrict-note"><span class="tiny muted">${esc(n.author.split(' · ')[0])} · ${esc(shortDate(n.date))}</span><p class="small">${esc(n.text)}</p></div>`).join('')}${plan?.items.length ? `<p class="tiny muted" style="margin-top:10px">Already in ${esc(planName(p, plan))}: ${esc(plan.items.filter(it => !it.done).slice(0, 2).map(it => it.text.split(':')[0]).join('; '))}${plan.items.length > 2 ? ` and ${plan.items.length - 2} more` : ''}.</p>` : ''}<p class="small" style="margin-top:10px">${a(`${playerHref(p)}?from=analysis&tab=notes`, `All notes (${notes.length}) →`, 'link small')}</p><p class="tiny muted" style="margin-top:6px">Check the steps above against these before you add them.</p></section>`;
  const nextStep = an.steps.filter(s => s.due && !dismissed.includes(s.id)).sort((x, y) => dayIndex(x.due) - dayIndex(y.due))[0];
  const checkinCard = `<section class="card pad checkin">${nextStep ? `<div><div class="upper">Next check-in</div><h3>${esc(fmtDate(nextStep.due, { weekday: 'long', month: 'short', day: 'numeric' }))}</h3><p class="small">${esc(nextStep.text)}. ${esc(nextStep.detail)}.</p></div>` : ''}<div><div class="upper">Next match · ${esc(fmtDate(mt.date || TODAY, { weekday: 'short', month: 'short', day: 'numeric' }))}</div><h3 class="tone-text-${mt.tone === 'red' ? 'bad' : mt.tone === 'green' ? 'good' : 'watch'}">${esc(mt.status)}</h3><p class="small">${esc(mt.text)}</p><p class="tiny muted" style="margin-top:6px">A suggestion for the head coach. The final call is the medical staff’s.</p></div></section>`;
  const tabs = [['timeline', 'How it developed', timelineCard], ['causes', 'Other causes checked', otherCard], ['compare', 'Compare', compareCard], ['ask', `Ask ${p.first}`, askCard], ['matters', 'Why it matters', `<section class="card pad">${mattersCard}</section>`]].filter(t => t[2]);
  const cur = tabs.find(t => t[0] === ui.anTab) || tabs[0];
  const evidence = `<section class="evidence"><div class="section-head wrap" style="margin:32px 0 12px"><div><h2>More evidence</h2><p class="muted small" style="margin-top:4px">Check the Agent’s reasoning before you act.</p></div></div>${tabSet('an', 'More evidence', tabs, cur, 'an-tab')}<div class="an-foot">${feedbackCard}</div></section>`;
  return shell(team, `${back(playerHref(p), p.name)}<div class="section-head wrap analysis-head"><div class="row"><span class="avatar big flagged">${esc(initials(p.name))}</span><div><h1>✦ Agent analysis</h1><p class="muted" style="margin-top:6px">${esc(p.name)} · ${esc(h.title)} · ${esc(windowNote)}</p></div></div><div class="row wrap">${store.reviewed[p.id]?.key === an.flag.key ? `${chip(`Reviewed ${shortDate(store.reviewed[p.id].at)}`, 'green')}${btn('Undo review', 'unreview', 'btn secondary', `data-pid="${p.id}"`)}` : btn('Mark as reviewed', 'review', 'btn secondary', `data-pid="${p.id}"`)}${btn('Copy summary for staff', 'share', 'btn secondary')}</div></div>
  <div class="an-layout"><div class="an-main">${take}${whyCards}${chatCard}${checkinCard}</div><aside class="an-side" aria-label="Plan and restrictions">${stepsCard}${restrictCard}</aside></div>
  ${evidence}`);
}

function planPage(team, p, from) {
  const plan = getPlan(p);
  const backTo = from === 'analysis' ? back(playerHref(p, '/analysis'), 'Agent analysis') : back(playerHref(p), p.name);
  if (!plan) return shell(team, `${backTo}<div class="page-heading"><h1>Start a plan for ${esc(p.first)}</h1><p class="muted">Plans hold the changes you make to her training. Steps you add from the Agent analysis land here too.</p></div><form class="card pad stack" id="plan-create" style="max-width:640px"><label class="small"><strong>Plan type</strong><select class="input" name="title">${['Strength plan', 'Recovery plan', 'Load plan', 'Training plan'].map(t => `<option ${t === planTitleFor(p) ? 'selected' : ''}>${t}</option>`).join('')}</select></label><label class="small"><strong>Goal</strong><input class="input" name="goal" placeholder="What should this plan achieve?"></label><label class="small"><strong>Planned sessions</strong><input class="input" name="total" type="number" min="1" max="40" value="6"></label><button class="btn">Start plan</button></form>`);
  return shell(team, `${backTo}<div class="section-head wrap"><div><h1>${esc(planName(p, plan))}</h1><p class="muted" style="margin-top:8px">${esc(p.name)} · started ${shortDate(plan.started)}</p></div>${agentBtn(`Ask about ${p.first}’s plan`, `player:${p.teamId}:${p.id}`, 'How is her plan going?')}</div>
  <div class="detail-grid"><div class="stack"><section class="card pad"><div class="upper">Goal</div><p style="margin-top:10px">${plan.goal ? esc(plan.goal) : '<span class="muted">No goal yet.</span>'}</p><div class="section-head" style="margin:24px 0 10px"><div class="upper">Progress</div><span class="small muted">${plan.done} of ${plan.total} sessions done</span></div><div class="progress"><span style="width:${Math.min(100, plan.done / plan.total * 100)}%"></span></div><div class="row wrap" style="margin-top:16px">${btn('+ Log a completed session', 'log-session', 'btn small')}${plan.done > 0 ? btn('Undo last session', 'unlog-session', 'btn small secondary') : ''}</div></section>
  <section class="card pad"><h2>Add a step</h2><form id="step-form" class="stack" style="gap:10px;margin-top:14px"><input class="input" name="text" placeholder="e.g. Hip mobility circuit before practice" required maxlength="140" aria-label="Step"><input class="input" name="detail" placeholder="How often / how much (optional)" maxlength="140" aria-label="Details"><div class="row wrap" style="gap:10px"><label class="small grow"><strong>Owner</strong><select class="input full" name="owner">${['S&C coach', 'Athletic trainer', 'Head coach'].map(o => `<option>${o}</option>`).join('')}</select></label><label class="small grow"><strong>Due (optional)</strong><input class="input full" type="date" name="due" min="${TODAY.getFullYear()}-${String(TODAY.getMonth() + 1).padStart(2, '0')}-${String(TODAY.getDate()).padStart(2, '0')}"></label></div><button class="btn">Add to plan</button></form></section></div>
  <section class="card pad"><div class="section-head"><h2>Steps</h2><span class="muted small">${plan.items.filter(i => i.done).length} of ${plan.items.length} complete</span></div>${plan.items.length ? plan.items.map(it => `<div class="plan-item ${it.done ? 'done' : ''}"><input type="checkbox" data-action="toggle-step" data-id="${it.id}" ${it.done ? 'checked' : ''} aria-label="Mark “${esc(it.text)}” complete"><div class="grow"><strong class="plan-text">${esc(it.text)}</strong>${it.detail ? `<p class="muted small">${esc(it.detail)}</p>` : ''}${it.why ? `<details class="step-why small"><summary>Why this helps</summary><p>${esc(it.why)}</p></details>` : ''}<div class="row wrap plan-meta">${it.owner ? chip(`Owner: ${ownerLabel(it.owner)}`) : ''}${it.recheck || it.due ? chip(`↻ ${it.recheck || `Due ${fmtDate(it.due, { weekday: 'short', month: 'short', day: 'numeric' })}`}`, it.due && !it.done && dayIndex(it.due) < N_DAYS - 1 ? 'red' : 'purple') : ''}<span class="tiny muted">${it.source === 'Agent analysis' ? chip('From Agent analysis', 'purple') : chip(it.source)} · added ${shortDate(it.added)}</span></div></div>${btn('Remove', 'remove-step', 'link small danger', `data-id="${it.id}"`)}</div>`).join('') : '<p class="muted">No steps yet. Add one here or from the Agent analysis.</p>'}</section></div>`);
}

function notFound(team) { return shell(team, `<section class="card pad"><h1>Page not found</h1><p class="muted" style="margin:10px 0 20px">That page doesn’t exist in this prototype.</p>${a(team ? teamHref(team) : '#/teams', 'Go to overview →', 'btn')}</section>`) }

// ---------- render ----------
// If a page ever throws, show what happened and a way out instead of a blank screen.
function render() {
  try { renderPage() } catch (err) {
    console.error(err);
    $('#app').innerHTML = `${header(ui.team)}<main class="shell"><section class="card pad" style="max-width:720px"><h1>Something went wrong on this page</h1><p class="muted" style="margin:10px 0">${esc(err.message)}</p><p class="small muted" style="margin-bottom:18px">If this keeps happening, saved demo data from an older version may be the cause. Resetting clears plans, notes and reviews saved in this browser.</p><div class="row wrap">${a('#/teams', 'Back to teams', 'btn secondary')}${btn('Reset demo data', 'reset', 'btn')}</div></section></main>`;
  }
}
function renderPage() {
  const { parts, query } = parseRoute();
  const route = parts.join('/');
  if (route !== ui.lastRoute) { ui.filter = 'All'; ui.query = ''; ui._statusApplied = false; ui.editingNote = false; ui.feedbackOpen = false; ui.anTab = null; ui.pTab = null; ui.overlay = null; window.scrollTo(0, 0); ui.lastRoute = route }
  let html, team = null;
  if (!authed()) html = parts[0] === 'forgot' ? forgotPage() : loginPage();
  else if (!parts.length || parts[0] === 'login' || parts[0] === 'forgot') { go('#/teams'); return }
  else if (parts[0] === 'teams') html = teamsPage();
  else {
    team = getTeam(parts[0]);
    if (!team) html = notFound(null);
    else if (parts.length === 1) html = dashboardPage(team);
    else if (parts[1] === 'roster') html = rosterPage(team, query);
    else if (parts[1] === 'flags') html = flagsPage(team);
    else if (parts[1] === 'trends') html = parts[2] ? trendDetailPage(team, null, parts[2]) : trendListPage(team, null);
    else if (parts[1] === 'p') {
      const p = getPlayer(team, parts[2]);
      if (!p) html = notFound(team);
      else if (!parts[3]) html = playerPage(team, p, query.from, query.tab);
      else if (parts[3] === 'trends') html = parts[4] ? trendDetailPage(team, p, parts[4], query.from) : trendListPage(team, p);
      else if (parts[3] === 'analysis') html = analysisPage(team, p);
      else if (parts[3] === 'plan') html = planPage(team, p, query.from);
      else html = notFound(team);
    } else html = notFound(team);
  }
  ui.team = team;
  $('#app').innerHTML = html;
  document.title = `SmartData${team ? ` · ${team.level}` : ''}`;
  renderOverlay();
}

// ---------- overlays ----------
function renderOverlay() {
  const root = $('#overlay'), o = ui.overlay;
  if (!o) { root.innerHTML = ''; return }
  const team = ui.team || TEAMS[0];
  const panel = (label, body, foot = '', head = `<h2>${label}</h2>`) => `<div class="overlay-backdrop" data-dismiss="true"><aside class="panel" role="dialog" aria-modal="true" aria-label="${esc(label)}"><div class="panel-head row between">${head}${btn('×', 'close', 'icon-btn', 'aria-label="Close"')}</div><div class="panel-body" id="panel-body">${body}</div>${foot}</aside></div>`;
  if (o === 'menu') {
    root.innerHTML = panel('Menu', `<div class="chat-bubble"><strong>Grace DiCicco</strong><p class="muted small">Strength & conditioning coach · UVM Women’s Soccer</p></div>${ui.team ? `<p class="upper" style="margin:28px 0 8px">${esc(teamLabel(team))}</p>${[['Dashboard', ''], ['Roster', '/roster'], ['Flags', '/flags'], ['Team trends', '/trends']].map(([n, r]) => a(teamHref(team, r), `${n}<span>→</span>`, 'menu-item')).join('')}` : ''}<p class="upper" style="margin:28px 0 8px">General</p>${a('#/teams', 'My teams<span>→</span>', 'menu-item')}${btn('✦ Ask Agent <span>→</span>', 'chat', 'menu-item', `data-ctx="team:${team.id}"`)}${btn('Notifications <span>→</span>', 'notifs', 'menu-item')}${btn('Help & glossary <span>→</span>', 'help', 'menu-item')}${btn('Reset demo data <span>↺</span>', 'reset', 'menu-item')}`, `<div class="panel-foot">${btn('Log out', 'logout', 'btn secondary full')}</div>`);
  } else if (o === 'notifs') {
    const items = notifItems(ui.team), unread = items.filter(n => !store.notifRead.includes(n.id));
    root.innerHTML = panel('Notifications', `<p class="muted small">Data syncs, re-checks that are due and messages from other staff. Flags are not sent here: they are on the ${ui.team ? a(teamHref(team, '/flags'), 'Flags page', 'link small') : 'Flags page'}.</p>${items.length ? items.map(n => `<a class="notif ${store.notifRead.includes(n.id) ? 'read' : ''}" href="${n.href}" data-action="notif-read" data-id="${esc(n.id)}"><span class="week-icon ${n.kind}" aria-hidden="true">${n.icon}</span><span class="grow"><strong class="small">${esc(n.title)}</strong><span class="muted tiny">${esc(n.sub)}</span></span><span class="tiny muted notif-when">${esc(n.when || '')}${store.notifRead.includes(n.id) ? '' : '<i class="dot blue" title="Unread"></i><span class="sr-only"> unread</span>'}</span></a>`).join('') : '<p class="empty">Nothing new.</p>'}`, `<div class="panel-foot">${unread.length ? btn(`Mark all ${unread.length} as read`, 'notifs-read-all', 'btn secondary full') : '<p class="small muted" style="text-align:center">You’re up to date.</p>'}</div>`);
  } else if (o === 'help') {
    root.innerHTML = panel('Help & glossary', `<h3>How flags work</h3><p class="muted small" style="margin:6px 0 18px">SmartData compares each athlete’s <strong>last ${FLAG_WINDOW} days</strong> with <strong>her own normal</strong>: her average from ${shortDate(SEASON_START)} to ${shortDate(dateAt(NORMAL_DAYS - 1))}. A metric is flagged when it moves past its flag rule below. Flags are suggestions for the staff to review, not diagnoses.</p><h3>Colors</h3><div style="margin:8px 0 18px">${legend()}</div><h3>Time window</h3><p class="muted small" style="margin:6px 0 18px">The 7 days / 28 days / Season buttons change what the trend cards and charts average over. Flags always use the last ${FLAG_WINDOW} days so they don’t change when you switch views.</p><h3>Metrics</h3>${GROUPS.map(g => `<p class="upper" style="margin:16px 0 4px">${g}</p><dl class="glossary">${METRICS.filter(m => m.group === g).map(m => `<dt>${esc(m.name)} <span class="muted small">· ${esc(m.unit)}</span></dt><dd>${esc(m.about)} <em>Source: ${esc(m.source)}.</em>${m.flag ? ` Flagged when it ${esc(flagRule(m))}.` : ''}</dd>`).join('')}</dl>`).join('')}<h3 style="margin-top:20px">Shortcuts</h3><p class="muted small">Press <kbd>/</kbd> to search the roster, <kbd>Esc</kbd> to close panels.</p>`);
  } else if (o === 'search') {
    root.innerHTML = `<div class="overlay-backdrop dialog-backdrop" data-dismiss="true"><div class="dialog" role="dialog" aria-modal="true" aria-label="Search players"><div class="panel-head row"><input id="overlay-search" class="input grow" type="search" placeholder="Search ${esc(team.level)} players by name or number…" aria-label="Search players" value="${esc(ui.query)}">${btn('×', 'close', 'icon-btn', 'aria-label="Close search"')}</div><div class="panel-body" id="search-results">${searchResults(team)}</div><div class="panel-foot row between">${a(teamHref(team, '/roster'), 'View full roster →')}<span class="muted small">Esc to close</span></div></div></div>`;
    requestAnimationFrame(() => { const e = $('#overlay-search'); if (e) { e.focus(); e.setSelectionRange(e.value.length, e.value.length) } });
  } else if (o === 'add-team') {
    root.innerHTML = `<div class="overlay-backdrop dialog-backdrop" data-dismiss="true"><form class="dialog" role="dialog" aria-modal="true" aria-label="Add a team" id="team-form"><div class="panel-head row between"><h2>Add a team</h2>${btn('×', 'close', 'icon-btn', 'aria-label="Close"')}</div><div class="panel-body stack" style="padding:20px">
    <label class="small"><strong>Team name</strong><input class="input full" name="name" value="UVM Men’s Soccer" required></label><label class="small"><strong>Level</strong><select class="input full" name="level"><option>Varsity</option><option>JV</option><option>Club</option></select></label>
    <fieldset class="small"><legend><strong>Data sources to connect</strong></legend>${['GPS vests', 'Heart-rate straps', 'Force plates', 'Overnight wearables', 'Wellness check-ins'].map((s, i) => `<label class="row" style="font-weight:400"><input type="checkbox" name="src" value="${s}" ${i < 3 ? 'checked' : ''}> ${s}</label>`).join('')}</fieldset>
    <p class="muted small">Athletes are invited to opt in to sharing their data. Nothing is collected until they accept.</p></div><div class="panel-foot row between">${btn('Cancel', 'close', 'btn secondary')}<button class="btn">Add team</button></div></form></div>`;
  } else if (o === 'chat') {
    const ctx = ui.chat.ctx, thread = ui.chat.threads[ctxKey(ctx)] ||= [];
    const p = ctx.player, label = p ? p.name : teamLabel(ctx.team);
    const sugg = p ? (flags(p).length ? ['Why is she flagged?', 'What should I change this week?', 'How is her plan going?', 'Compare her to the team'] : ['How is she trending?', 'Is she ready to play?', 'How is her sleep?']) : ['Who should I check in with today?', 'Summarize team workload', 'How is team recovery?', 'Whose devices haven’t synced?'];
    const intro = p ? (flags(p).length ? `I’m looking at ${p.name}. She has ${flags(p).length} metric${flags(p).length > 1 ? 's' : ''} outside her normal range, led by: ${flagShort(p, flags(p)[0])}.` : `I’m looking at ${p.name}. Everything is within her normal range right now.`) : `I’m looking at ${teamLabel(ctx.team)}. ${ctx.team.players.filter(x => flags(x).length).length} players are flagged this week.`;
    root.innerHTML = panel('SmartData Agent', `<div class="context-bar"><span class="small">Context: <strong>${esc(label)}</strong></span>${p ? btn('Switch to whole team', 'chat-team', 'link small') : ''}</div><div class="chat-msg agent-msg">${esc(intro)}</div>${thread.map(m => m.role === 'user' ? `<div class="chat-msg user-msg">${esc(m.text)}</div>` : `<div class="chat-msg agent-msg">${m.html}</div>`).join('')}<p class="upper" style="margin:20px 0 10px">Try asking</p><div class="chat-actions">${sugg.map(s => btn(esc(s), 'suggest', 'chip-btn', `data-value="${esc(s)}"`)).join('')}</div>`,
      `<form class="panel-foot" id="chat-form"><div class="row"><input class="input grow" name="message" placeholder="${p ? `Ask about ${esc(p.first)}…` : 'Ask about your team…'}" aria-label="Message the Agent" autocomplete="off"><button class="btn agent" aria-label="Send">↑</button></div><p class="tiny muted" style="margin-top:8px">Demo agent: answers are built from the sample data with simple rules, not a live AI model.</p></form>`,
      `<div><h2>✦ SmartData Agent</h2><p class="small muted">${p ? `About ${esc(p.first)}` : 'Whole team'} · flags use the last ${FLAG_WINDOW} days</p></div>`);
    const b = $('#panel-body'); b.scrollTop = b.scrollHeight;
    requestAnimationFrame(() => $('#chat-form input')?.focus());
  }
}
function searchResults(team) {
  const q = ui.query.toLowerCase().trim();
  const ms = team.players.filter(p => !q || p.name.toLowerCase().includes(q) || String(p.number) === q.replace('#', '')).slice(0, 8);
  return ms.length ? ms.map(p => playerRow(p, 'roster', 'search')).join('') : '<p class="empty">No players found.</p>';
}

// ---------- agent chat ----------
const lname = k => /^[A-Z]{2,}/.test(M[k].name) ? M[k].name : M[k].name.toLowerCase();
const ctxKey = c => c.player ? `p:${c.player.id}` : `t:${c.team.id}`;
function parseCtx(s) {
  const [kind, tid, pid] = (s || '').split(':'); const team = getTeam(tid) || ui.team || TEAMS[0];
  return kind === 'player' ? { team, player: getPlayer(team, pid) } : { team, player: null };
}
const METRIC_WORDS = [[/sleep/, 'sleep'], [/hrv|variability/, 'hrv'], [/resting|heart rate|\bhr\b/, 'rhr'], [/recover/, 'recovery'], [/readiness|ready to train/, 'readiness'], [/ratio|acwr|spike/, 'acwr'], [/high.speed|hsr/, 'hsr'], [/sprint/, 'sprints'], [/distance|mileage|miles/, 'distance'], [/load|workload/, 'load'], [/balance|left|right|imbalance|asymmetr/, 'balance'], [/gap|force plate/, 'imbalance'], [/jump|cmj|power/, 'cmj'], [/speed/, 'peak'], [/minute/, 'minutes'], [/accel|decel|cutting/, 'accel'], [/zone|z4|z5|intensity/, 'z45']];
function agentAnswer(q, ctx) {
  const t = q.toLowerCase(), team = ctx.team, d = winDays();
  const link = (href, label) => `<a class="link small" href="${href}" data-close>${esc(label)} →</a>`;
  const named = team.players.find(p => t.includes(p.name.toLowerCase()) || new RegExp(`\\b${p.first.toLowerCase()}\\b`).test(t) && team.players.filter(x => x.first === p.first).length === 1);
  if (named && named !== ctx.player) { ctx.player = named }
  const p = ctx.player;
  const metric = METRIC_WORDS.find(([re]) => re.test(t))?.[1];
  if (p) {
    const fl = flags(p), an = analysisFor(p), plan = getPlan(p);
    if (/why|flag|wrong|cause|happen|concern/.test(t)) return an ? `${esc(an.summary)} ${esc(an.detail)}<div class="chat-actions">${link(playerHref(p, '/analysis'), 'Open the full analysis')}</div>` : `${esc(p.first)} has no active flags. Every metric is within her normal range over the last ${FLAG_WINDOW} days.`;
    if (/plan|program|progress/.test(t)) return plan ? `${esc(planName(p, plan))}: ${plan.done} of ${plan.total} sessions done, ${plan.items.length} steps (${plan.items.filter(i => i.done).length} complete).${plan.items.length ? ` Most recent: “${esc(plan.items.at(-1).text)}”.` : ''}<div class="chat-actions">${link(playerHref(p, '/plan'), 'View plan')}</div>` : `${esc(p.first)} doesn’t have a plan yet.<div class="chat-actions">${link(playerHref(p, '/plan'), 'Start a plan')}</div>`;
    if (/change|next|recommend|should i|do about/.test(t)) return an ? `Here’s what I’d suggest:<ol>${an.steps.map(s => `<li><strong>${esc(s.text)}</strong>: ${esc(s.detail)}</li>`).join('')}</ol><div class="chat-actions">${link(playerHref(p, '/analysis'), 'Add these to her plan')}</div>` : `Nothing needs to change based on her data. Keep her on her current program.`;
    if (metric && !sharesKey(p, metric)) return `${esc(p.first)} hasn’t shared her ${esc(lname(metric))} from her own wearable, so I can’t see it. You can ask her to share from the <strong>Sharing &amp; athlete view</strong> tab on her profile.`;
    if (/compare|team|others|average/.test(t)) { const k = metric || fl[0]?.key || 'load', s = playerStat(p, k, d), ts = teamStat(team, k, d); return `${esc(M[k].name)} over the ${esc(winLabel())}: ${esc(p.first)} ${esc(fmt(k, s.current))} vs. team average ${esc(fmt(k, ts.current))} ${esc(M[k].unit)}. Compared to her own normal she’s ${esc(s.text.toLowerCase())}.<div class="chat-actions">${link(playerHref(p, `/trends/${k}`), `See ${M[k].name.toLowerCase()}`)}</div>` }
    if (/play|game|match|available|ready/.test(t) && !metric) return `${esc(p.first)} is <strong>${esc(p.status)}</strong>${p.statusReason ? ` (${esc(p.statusReason)})` : ''}. Her readiness is ${esc(fmt('readiness', playerStat(p, 'readiness', 7).current))} / 100 this week${fl.length ? ` and she has ${fl.length} active flag${fl.length > 1 ? 's' : ''}` : ''}. The final call is the medical staff’s.`;
    if (metric) { const s = playerStat(p, metric, d); return `${esc(p.first)}’s ${esc(lname(metric))} over the ${esc(winLabel())}: <strong>${esc(fmt(metric, s.current))} ${esc(M[metric].unit)}</strong> vs. her normal of ${esc(fmt(metric, s.normal))} (${esc(s.text.toLowerCase())}).${s.tone === 'bad' ? ' That’s outside her normal range.' : ''}<div class="chat-actions">${link(playerHref(p, `/trends/${metric}`), 'See the trend')}</div>` }
    if (/trend|doing|how is|overview|summar/.test(t)) { const moved = METRICS.filter(m => m.key !== 'minutes').map(m => [m, playerStat(p, m.key, d)]).filter(([, s]) => !s.missing && s.dir !== 'flat').sort((x, y) => y[1].severity - x[1].severity).slice(0, 3); return `Over the ${esc(winLabel())}, the biggest changes for ${esc(p.first)} are: ${moved.map(([m, s]) => `${esc(m.name.toLowerCase())} ${esc(s.text.toLowerCase())}`).join('; ') || 'none, she’s steady across the board'}.<div class="chat-actions">${link(playerHref(p, '/trends'), 'All her trends')}</div>` }
  } else {
    const fl = team.players.filter(x => flags(x).length).sort(byConcern);
    if (/sync|device|missing|wearable/.test(t)) { const st = team.players.filter(x => x.stale && !syncedIds.has(x.id)); return st.length ? `${st.map(x => `<a class="link" href="${playerHref(x)}" data-close>${esc(x.name)}</a> (last sync ${shortDate(x.stale)})`).join(', ')}. Her recent data is missing until the device syncs.` : 'All devices have synced in the last 24 hours.' }
    if (/\bout\b|injur|avail/.test(t)) { const out = team.players.filter(x => x.status === 'Out'), mod = team.players.filter(x => x.status === 'Modified'); return `${team.players.length - out.length - mod.length} full go, ${mod.length} modified, ${out.length} out.<br>Out: ${out.map(x => `${esc(x.name)} (${esc(x.statusReason.split(' · ')[0])})`).join(', ') || 'none'}.<div class="chat-actions">${link(teamHref(team, '/roster?status=Out'), 'See roster')}</div>` }
    if (/who|check|today|flag|priority|first|worr/.test(t)) return fl.length ? `Start with these:<ol>${fl.slice(0, 3).map(x => `<li><a class="link" href="${playerHref(x, '', 'flags')}" data-close>${esc(x.name)}</a>: ${esc(flagShort(x, flags(x)[0]))}</li>`).join('')}</ol>${fl.length > 3 ? `${fl.length - 3} more are flagged.` : ''}<div class="chat-actions">${link(teamHref(team, '/flags'), 'All flags')}</div>` : 'No one is flagged this week.';
    const k = metric || (/workload/.test(t) ? 'load' : /recover/.test(t) ? 'recovery' : null);
    if (k || /summar|overview|team/.test(t)) {
      const keys = k ? (k === 'load' ? ['load', 'distance', 'hsr'] : k === 'recovery' ? ['recovery', 'sleep', 'hrv'] : [k]) : ['load', 'sleep', 'hrv'];
      const outliers = team.players.map(x => [x, playerStat(x, keys[0], d)]).filter(([, s]) => s.tone === 'bad').map(([x]) => x);
      return `Team averages over the ${esc(winLabel())}:<ul>${keys.map(kk => { const s = teamStat(team, kk, d); return `<li>${esc(M[kk].name)}: ${esc(fmt(kk, s.current))} ${esc(M[kk].unit)} (${esc(s.text.toLowerCase())})</li>` }).join('')}</ul>${outliers.length ? `Outside their normal on ${esc(M[keys[0]].name.toLowerCase())}: ${outliers.map(x => `<a class="link" href="${playerHref(x)}" data-close>${esc(x.name)}</a>`).join(', ')}.` : ''}<div class="chat-actions">${link(teamHref(team, `/trends/${keys[0]}`), `Team ${M[keys[0]].name.toLowerCase()}`)}</div>`;
    }
  }
  return `I can answer questions about ${p ? `${esc(p.first)}’s flags, plan, and any metric` : 'flags, availability, syncing, and team metrics'} (sleep, HRV, load, balance, sprints…). Try one of the suggestions below${p ? '' : ', or mention a player by name'}.`;
}
function sendChat(text, inline = false) {
  const ctx = ui.chat.ctx, before = ctxKey(ctx);
  (ui.chat.threads[before] ||= []).push({ role: 'user', text });
  const html = agentAnswer(text, ctx);
  const after = inline ? before : ctxKey(ctx);
  if (after !== before) ui.chat.threads[after] = (ui.chat.threads[after] || []).concat({ role: 'user', text });
  ui.chat.threads[after].push({ role: 'agent', html });
  if (!inline) { renderOverlay(); return }
  // Inline chat (Agent analysis): redraw the page, keep the newest answer in view and the cursor in the box.
  render(); const t = $('#inline-thread'); if (t) t.scrollTop = t.scrollHeight; $('#inline-chat-form input')?.focus({ preventScroll: true });
}

// ---------- toast ----------
function toast(message, actions = []) {
  document.querySelector('.toast')?.remove();
  const d = document.createElement('div'); d.className = 'toast'; d.setAttribute('role', 'status');
  d.innerHTML = `<span>${esc(message)}</span>${actions.map((x, i) => `<button type="button" data-t="${i}">${esc(x[0])}</button>`).join('')}`;
  d.addEventListener('click', e => { const i = e.target.dataset.t; if (i != null) { actions[i][1](); d.remove() } });
  document.body.append(d);
  setTimeout(() => d.remove(), actions.length ? 7000 : 3500);
}

// ---------- actions ----------
const curTrend = () => { const { parts } = parseRoute(), team = getTeam(parts[0]); return parts[1] === 'p' ? { team, p: getPlayer(team, parts[2]), key: parts[4] } : { team, p: null, key: parts[2] } };
function copyText(text, okMessage) {
  const done = () => toast(okMessage);
  const fallback = () => { const t = document.createElement('textarea'); t.value = text; t.setAttribute('readonly', ''); t.style.cssText = 'position:fixed;opacity:0;left:-9999px'; document.body.append(t); t.select(); try { document.execCommand('copy'); done() } catch { toast('Couldn’t copy automatically. Select and copy the text manually.') } t.remove() };
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, fallback); else fallback();
}
const curPlayer = () => { const { parts } = parseRoute(); return parts[1] === 'p' ? getPlayer(getTeam(parts[0]), parts[2]) : null };
function addStepToPlan(p, step) {
  const created = !store.plans[p.id] && !p.plan;
  const plan = ensurePlan(p);
  const item = { id: 'i' + Date.now(), stepId: step.id, text: step.text, detail: step.detail, source: 'Agent analysis', added: nowStamp(), done: false, owner: step.owner || null, why: step.why || null, recheck: step.recheck || null, due: step.due || null };
  plan.items.push(item); save(); render();
  toast(`Added to ${planName(p, plan)}${created ? ' (new plan started)' : ''}.`, [['View plan', () => go(playerHref(p, '/plan', 'analysis'))], ['Undo', () => { plan.items = plan.items.filter(i => i !== item); if (created && !plan.items.length) delete store.plans[p.id]; save(); render(); toast('Step removed from the plan.') }]]);
}

const ACTIONS = {
  close: () => { ui.overlay = null; ui.query = ''; renderOverlay() },
  menu: () => { ui.overlay = 'menu'; renderOverlay() },
  help: () => { ui.overlay = 'help'; renderOverlay() },
  search: () => { ui.query = ''; ui.overlay = 'search'; renderOverlay() },
  chat: b => { const c = parseCtx(b.dataset.ctx || (curPlayer() ? `player:${curPlayer().teamId}:${curPlayer().id}` : `team:${(ui.team || TEAMS[0]).id}`)); ui.chat.ctx = c; ui.overlay = 'chat'; renderOverlay(); if (b.dataset.q) sendChat(b.dataset.q) },
  'chat-team': () => { ui.chat.ctx = { team: ui.chat.ctx.team, player: null }; renderOverlay() },
  suggest: b => { if (b.dataset.inline) ui.chat.ctx = parseCtx(b.dataset.ctx); sendChat(b.dataset.value, !!b.dataset.inline) },
  notifs: () => { ui.overlay = 'notifs'; renderOverlay() },
  'notif-read': b => { if (!store.notifRead.includes(b.dataset.id)) { store.notifRead.push(b.dataset.id); save() } if (b.getAttribute('href') === location.hash) render() },
  'notifs-read-all': () => { store.notifRead = [...new Set(store.notifRead.concat(notifItems(ui.team).map(n => n.id)))]; save(); render() },
  'retry-save': () => { if (save()) { render(); toast('Saved.') } else { render(); toast('Still can’t save. Free up browser storage or allow site data, then try again.') } },
  'add-all-steps': () => {
    const p = curPlayer(), dismissed = store.dismissed[p.id] || [], todo = analysisFor(p).steps.filter(s => !stepInPlan(p, s) && !dismissed.includes(s.id)); if (!todo.length) return;
    const created = !store.plans[p.id] && !p.plan, plan = ensurePlan(p);
    const items = todo.map((step, i) => ({ id: 'i' + Date.now() + i, stepId: step.id, text: step.text, detail: step.detail, source: 'Agent analysis', added: nowStamp(), done: false, owner: step.owner || null, why: step.why || null, recheck: step.recheck || null, due: step.due || null }));
    plan.items.push(...items); save(); render();
    toast(`Added ${items.length} steps to ${planName(p, plan)}${created ? ' (new plan started)' : ''}.`, [['View plan', () => go(playerHref(p, '/plan', 'analysis'))], ['Undo', () => { plan.items = plan.items.filter(i => !items.includes(i)); if (created && !plan.items.length) delete store.plans[p.id]; save(); render(); toast('Steps removed from the plan.') }]]);
  },
  'copy-trend': () => {
    const { team, p, key } = curTrend(), d = winDays(), s = p ? playerStat(p, key, d) : teamStat(team, key, d);
    const tmp = document.createElement('div'); tmp.innerHTML = trendRead(team, p, key, s, d);
    copyText(`SmartData: ${p ? p.name : teamLabel(team)} · ${M[key].name} (${winLabel()})\n${tmp.textContent.replace(' Open the Agent analysis →', '')}\nSource: ${M[key].source}. Generated ${fmtDate(TODAY)}; sample data.`, 'Summary copied. Paste it into an email or the staff chat.');
  },
  'export-trend': () => {
    const { team, p, key } = curTrend(), d = winDays(), series = p ? seriesOf(p, key) : tSeries(team, key), start = Math.max(0, N_DAYS - d), m = M[key];
    const rows = [['date', `${m.name} (${m.unit})`, p ? 'team average' : null].filter(Boolean)];
    for (let i = start; i < N_DAYS; i++) if (series[i] != null) { const dt = dateAt(i), iso = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`; rows.push([iso, +series[i].toFixed(Math.max(m.dp, 2)), p ? (tSeries(team, key)[i] == null ? '' : +tSeries(team, key)[i].toFixed(Math.max(m.dp, 2))) : null].filter(x => x !== null)) }
    const csv = rows.map(r => r.map(c => /[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : c).join(',')).join('\n');
    const link = document.createElement('a'); link.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv' })); link.download = `smartdata-${p ? p.id : team.id}-${key}.csv`; document.body.append(link); link.click(); link.remove(); setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    toast(`Downloaded ${rows.length - 1} days of ${lname(key)} as a CSV file.`);
  },
  sso: () => { sessionStorage.setItem('smartdata-auth', 'sso'); go('#/teams') },
  logout: () => { sessionStorage.removeItem('smartdata-auth'); localStorage.removeItem('smartdata-auth'); ui.overlay = null; go('#/login'); render() },
  window: b => { store.window = b.dataset.value; save(); render() },
  filter: b => { ui.filter = b.dataset.value; render() },
  review: b => { const p = curPlayer(); store.reviewed[p.id] = { key: flags(p)[0].key, at: nowStamp() }; save(); render(); toast(`Flag marked as reviewed. It moves to the bottom of the flags list.`, [['Undo', () => { delete store.reviewed[p.id]; save(); render() }]]) },
  unreview: () => { const p = curPlayer(); delete store.reviewed[p.id]; save(); render() },
  sync: b => { b.disabled = true; b.textContent = 'Syncing…'; setTimeout(() => { syncedIds.add(b.dataset.pid); store.synced = [...syncedIds]; save(); clearCaches(); render(); toast('Sync complete. Her data is up to date.') }, 1200) },
  'dismiss-warn': b => b.closest('.warn').remove(),
  'add-note': () => { ui.editingNote = true; ui.pTab = 'notes'; render(); $('#note-form input')?.focus() },
  'cancel-note': () => { ui.editingNote = false; render() },
  'delete-note': b => { const p = curPlayer(), list = store.notes[p.id], [removed] = list.splice(+b.dataset.i, 1); save(); render(); toast('Note deleted.', [['Undo', () => { list.splice(+b.dataset.i, 0, removed); save(); render() }]]) },
  'add-step': b => { const p = curPlayer(), step = analysisFor(p).steps.find(s => s.id === b.dataset.step); addStepToPlan(p, step) },
  'dismiss-step': b => { const p = curPlayer(); (store.dismissed[p.id] ||= []).push(b.dataset.step); save(); render(); toast('Recommendation dismissed.', [['Undo', () => { store.dismissed[p.id] = store.dismissed[p.id].filter(x => x !== b.dataset.step); save(); render() }]]) },
  'restore-step': b => { const p = curPlayer(); store.dismissed[p.id] = (store.dismissed[p.id] || []).filter(x => x !== b.dataset.step); save(); render() },
  share: () => copyText(analysisFor(curPlayer())?.shareText || '', 'Summary copied. Paste it into an email or the staff chat.'),
  'feedback-yes': () => { const p = curPlayer(); store.feedback.push({ pid: p.id, helpful: true, at: nowStamp() }); save(); toast('Thanks, that helps the Agent learn what’s useful.') },
  'feedback-no': () => { ui.feedbackOpen = true; render(); $('#feedback-form textarea')?.focus() },
  'feedback-cancel': () => { ui.feedbackOpen = false; render() },
  'toggle-step': b => { const p = curPlayer(), it = ensurePlan(p).items.find(i => i.id === b.dataset.id); it.done = b.checked; save(); render() },
  'remove-step': b => { const p = curPlayer(), plan = ensurePlan(p), idx = plan.items.findIndex(i => i.id === b.dataset.id), [it] = plan.items.splice(idx, 1); save(); render(); toast(`Removed “${it.text}”.`, [['Undo', () => { plan.items.splice(idx, 0, it); save(); render() }]]) },
  'log-session': () => { const p = curPlayer(), plan = ensurePlan(p); plan.done = Math.min(plan.total, plan.done + 1); save(); render(); toast(`Session logged: ${plan.done} of ${plan.total}.`, [['Undo', () => { plan.done--; save(); render() }]]) },
  'unlog-session': () => { const p = curPlayer(), plan = ensurePlan(p); plan.done = Math.max(0, plan.done - 1); save(); render() },
  'week-all': () => { ui.weekAll = !ui.weekAll; render() },
  'week-done': b => { const plan = store.plans[b.dataset.pid], it = plan?.items.find(i => i.id === b.dataset.id); if (!it) return; it.done = true; save(); render(); toast(`Done: ${it.text}`, [['Undo', () => { it.done = false; save(); render() }]]) },
  'an-tab': b => { ui.anTab = b.dataset.value; render() },
  'p-tab': b => { ui.pTab = b.dataset.value; ui.editingNote = false; render() },
  'request-share': b => { const p = curPlayer(); store.shareRequests[p.id] = nowStamp(); save(); render(); toast(`Request sent to ${p.first}. She’ll see it in her athlete view and can choose what to share.`) },
  'add-team': () => { ui.overlay = 'add-team'; renderOverlay() },
  'remove-team': b => { if (!confirm('Remove this team from SmartData?')) return; store.customTeams = store.customTeams.filter(t => t.id !== b.dataset.team); save(); go('#/teams') },
  'custom-sync': () => toast('No data yet. Devices usually sync overnight after athletes opt in.'),
  reset: () => { if (!confirm('Reset all demo plans, notes, reviews and teams in this browser?')) return; store = blankStore(); syncedIds = new Set(); save(); clearCaches(); ui.overlay = null; render(); toast('Demo data reset.') },
};

document.addEventListener('click', e => {
  if (e.target.matches('[data-dismiss]')) { ACTIONS.close(); return }
  // Any link inside a panel (menu, search, chat) closes it. If the link points to the page
  // you're already on, the URL doesn't change and no hashchange fires, so close it here.
  const link = e.target.closest('#overlay a[href]');
  if (link || e.target.closest('[data-close]')) {
    ui.overlay = null; ui.query = ''; renderOverlay();
    if (link && link.getAttribute('href') === location.hash) window.scrollTo(0, 0);
  }
  const b = e.target.closest('[data-action]'); if (!b) return;
  const fn = ACTIONS[b.dataset.action]; if (fn) fn(b, e);
  if (ui.saveFailed && !$('.save-warn')) render();
});
document.addEventListener('submit', e => {
  e.preventDefault(); const f = e.target, v = n => f.elements[n]?.value.trim() || '';
  if (f.id === 'login-form') {
    const email = v('email'), pw = f.elements.password.value, errs = { emailValue: email };
    if (!email) errs.email = 'Enter your work email.'; else if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.email = 'That doesn’t look like an email address.';
    if (!pw) errs.password = 'Enter your password.'; else if (pw.length < 6) errs.password = 'Passwords are at least 6 characters.';
    if (errs.email || errs.password) { ui.loginErrors = errs; render(); $(errs.email ? '[name=email]' : '[name=password]').focus(); return }
    ui.loginErrors = {}; (f.elements.remember.checked ? localStorage : sessionStorage).setItem('smartdata-auth', email); go('#/teams');
  } else if (f.id === 'forgot-form') {
    const email = v('email'); if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { $('#forgot-err').textContent = 'Enter a valid email address.'; return }
    ui.forgotSent = email; render();
  } else if (f.id === 'chat-form') { const t = v('message'); if (t) sendChat(t) }
  else if (f.id === 'inline-chat-form') { const t = v('message'); if (t) { ui.chat.ctx = parseCtx(f.dataset.ctx); sendChat(t, true) } }
  else if (f.id === 'note-form') { const p = curPlayer(), t = v('note'); if (!t) return; (store.notes[p.id] ||= []).unshift({ author: 'Grace DiCicco · S&C coach (you)', date: nowStamp(), text: t, shared: !!f.elements.share?.checked }); ui.editingNote = false; save(); render(); toast('Note saved. Staff on this team can see it.') }
  else if (f.id === 'checkin-form') { const p = curPlayer(), t = v('text'); if (!t) return; (store.notes[p.id] ||= []).unshift({ author: 'You (athlete check-in)', date: nowStamp(), text: t }); save(); render(); toast(`Saved to ${p.first}’s notes.`, [['View', () => go(playerHref(p))]]) }
  else if (f.id === 'feedback-form') { const p = curPlayer(); store.feedback.push({ pid: p.id, helpful: false, text: v('text'), at: nowStamp() }); ui.feedbackOpen = false; save(); render(); toast('Feedback sent. The Agent will flag this analysis for review.') }
  else if (f.id === 'step-form') { const p = curPlayer(), plan = ensurePlan(p); const due = v('due'); plan.items.push({ id: 'i' + Date.now(), text: v('text'), detail: v('detail'), source: 'You', added: nowStamp(), done: false, owner: v('owner') || null, due: due ? toDate(due).toISOString() : null }); save(); render(); toast('Step added to the plan.'); $('#step-form input')?.focus() }
  else if (f.id === 'plan-create') { const p = curPlayer(); store.plans[p.id] = { title: v('title'), goal: v('goal'), started: nowStamp(), done: 0, total: Math.max(1, +v('total') || 6), items: [] }; save(); render(); toast(`${planName(p)} started.`) }
  else if (f.id === 'team-form') { const id = 'team-' + Date.now(); store.customTeams.push({ id, name: v('name'), level: v('level'), coach: 'Staff: you', lastSync: 'Not synced yet', sources: [...f.querySelectorAll('[name=src]:checked')].map(x => x.value) }); save(); ui.overlay = null; go(`#/${id}`); toast('Team added. Data appears after the first sync.') }
});
document.addEventListener('input', e => {
  if (e.target.id === 'list-search') { ui.query = e.target.value; const pos = e.target.selectionStart; render(); const i = $('#list-search'); i.focus(); i.setSelectionRange(pos, pos) }
  else if (e.target.id === 'overlay-search') { ui.query = e.target.value; $('#search-results').innerHTML = searchResults(ui.team || TEAMS[0]) }
});
document.addEventListener('change', e => {
  if (e.target.dataset.change === 'sort') { ui.sort = e.target.value; render() }
  else if (e.target.dataset.change === 'show-reviewed') { ui.showReviewed = e.target.checked; render() }
});
document.addEventListener('keydown', e => {
  const tab = e.target.closest?.('[role=tab]');
  if (tab && ['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
    e.preventDefault();
    const all = [...tab.parentElement.querySelectorAll('[role=tab]')], i = all.indexOf(tab);
    const next = all[e.key === 'Home' ? 0 : e.key === 'End' ? all.length - 1 : (i + (e.key === 'ArrowRight' ? 1 : -1) + all.length) % all.length];
    const id = next.id; next.click(); document.getElementById(id)?.focus();
    return;
  }
  if (e.key === 'Escape' && ui.overlay) { ACTIONS.close() }
  else if (e.key === '/' && !ui.overlay && ui.team?.players.length && !/INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) { e.preventDefault(); ACTIONS.search() }
});
window.addEventListener('hashchange', render);
render();

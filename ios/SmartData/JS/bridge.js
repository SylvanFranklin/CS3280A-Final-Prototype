'use strict';
// JSON API for the SwiftUI app. Every function returns a JSON string.
var SD = (() => {
  const strip = h => String(h ?? '').replace(/<a [^>]*>[^<]*→<\/a>/g, '').replace(/<\/(ol|ul|p)>/g, '\n').replace(/<li>/g, '\n• ').replace(/<br>/g, '\n').replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/ →/g, '').trim();
  const iso = d => { if (!d) return null; const x = toDate(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}` };
  const J = v => JSON.stringify(v);
  const T = id => getTeam(id), P = (tid, pid) => getPlayer(T(tid), pid);
  const setWindow = w => { if (w && WINDOWS[w]) store.window = w };
  const val = (k, v) => v == null ? '—' : fmt(k, v);
  const row = p => {
    const f = flags(p)[0], c = concernOf(p), an = f && p.status !== 'Out' ? analysisFor(p) : null;
    return { id: p.id, teamId: p.teamId, name: p.name, first: p.first, initials: initials(p.name), number: p.number, position: p.position, pos: p.pos, year: p.year || '',
      status: p.status, statusReason: p.statusReason || '', concern: c?.level || null, flagCount: flags(p).length, flagTitle: f ? flagHeadline(p, f).title : null,
      category: f?.category || null, reviewed: !!isReviewed(p), stale: p.stale && !syncedIds.has(p.id) ? fmtDate(p.stale) : null,
      nextMatch: an?.match ? { status: an.match.status, tone: an.match.tone } : null };
  };
  const card = (series, key, s, d) => {
    const m = M[key], start = Math.max(0, N_DAYS - d);
    return { key, name: m.name, group: m.group, category: CATEGORY[m.group], unit: m.unit, source: m.source, about: m.about, missing: !!s.missing,
      value: val(key, s.current), normal: val(key, s.normal), text: s.text || 'No data', tone: s.tone || 'neutral',
      spark: series.slice(start).filter(v => v != null) };
  };
  return {
    meta: () => J({ today: fmtDate(TODAY, { weekday: 'long', month: 'long', day: 'numeric' }), flagWindow: FLAG_WINDOW, windowNote, model: LLM_DEFAULTS.model, base: LLM_DEFAULTS.base,
      groups: GROUPS, metrics: METRICS.map(m => ({ key: m.key, name: m.name, group: m.group, unit: m.unit, source: m.source, about: m.about, rule: m.flag ? flagRule(m) : null })) }),
    teams: () => J(TEAMS.map(t => ({ id: t.id, name: t.name, level: t.level, coach: t.coach, lastSync: t.lastSync, count: t.players.length,
      flagged: t.players.filter(p => flags(p).length).length, out: t.players.filter(p => p.status === 'Out').length, modified: t.players.filter(p => p.status === 'Modified').length }))),
    dashboard: (tid, w) => {
      setWindow(w); const t = T(tid), ps = t.players, d = winDays();
      const count = s => ps.filter(p => p.status === s).length;
      return J({ id: t.id, title: teamLabel(t), lastSync: t.lastSync, count: ps.length, full: count('Full go'), modified: count('Modified'), out: count('Out'),
        flagged: ps.filter(p => flags(p).length).sort(byConcern).map(row),
        week: weekItems(t).map(x => ({ day: fmtDate(dateAt(x.day), { weekday: 'short', month: 'short', day: 'numeric' }), today: x.day === N_DAYS - 1, kind: x.kind, text: x.text, sub: x.sub, overdue: !!x.overdue })),
        trends: ['distance', 'load', 'sleep', 'hrv'].map(k => card(tSeries(t, k), k, teamStat(t, k, d), d)), windowLabel: winLabel() });
    },
    roster: tid => J(T(tid).players.slice().sort((a, b) => a.last.localeCompare(b.last)).map(row)),
    flagged: tid => J(T(tid).players.filter(p => flags(p).length).sort(byConcern).map(row)),
    player: (tid, pid, w) => {
      setWindow(w); const t = T(tid), p = P(tid, pid), d = winDays(), plan = getPlan(p);
      const notes = (store.notes[p.id] || []).concat(p.seedNotes.map(([author, date, text]) => ({ author, date, text })));
      return J({ row: row(p), windowLabel: winLabel(),
        flags: flags(p).map(f => ({ key: f.key, ...flagHeadline(p, f), since: f.since ? fmtDate(f.since) : null, category: f.category, severity: f.severity })),
        groups: GROUPS.map(g => ({ name: g, metrics: METRICS.filter(m => m.group === g).map(m => sharesKey(p, m.key) ? card(seriesOf(p, m.key), m.key, playerStat(p, m.key, d), d) : { key: m.key, name: m.name, group: g, category: CATEGORY[g], unit: m.unit, source: m.source, about: m.about, missing: true, locked: true, value: '—', normal: '—', text: 'Not shared', tone: 'neutral', spark: [] }) })),
        hidden: p.sharing.hidden.map(k => M[k].name), shareRequested: !!store.shareRequests[p.id],
        plan: plan ? { title: plan.title, goal: plan.goal || '', done: plan.done, total: plan.total, items: plan.items.length, complete: plan.items.filter(i => i.done).length } : null,
        notes: notes.map(n => ({ author: n.author || '', date: n.date ? fmtDate(n.date) : '', text: n.text })), movement: movement(p, d) });
    },
    trend: (tid, pid, key, w) => {
      setWindow(w); const t = T(tid), p = pid ? P(tid, pid) : null, d = winDays(), m = M[key];
      const series = p ? seriesOf(p, key) : tSeries(t, key), team = tSeries(t, key), s = p ? playerStat(p, key, d) : teamStat(t, key, d);
      const start = Math.max(0, N_DAYS - d), points = [];
      for (let i = start; i < N_DAYS; i++) if (series[i] != null) points.push({ date: iso(dateAt(i)), value: series[i], team: p ? team[i] : null });
      return J({ key, name: m.name, unit: m.unit, about: m.about, source: m.source, rule: m.flag ? flagRule(m) : null, value: val(key, s.current), normalText: val(key, s.normal),
        normal: s.normal ?? null, spread: s.spread ?? null, text: s.text || '', tone: s.tone || 'neutral', points, read: strip(trendRead(t, p, key, s, d)),
        flagged: p ? flags(p).some(f => f.key === key) : false, windowLabel: winLabel(), locked: p ? !sharesKey(p, key) : false });
    },
    analysis: (tid, pid) => {
      const p = P(tid, pid), an = analysisFor(p); if (!an) return J(null);
      const dismissed = store.dismissed[p.id] || [];
      return J({ title: an.headline.title, sub: an.headline.sub, summary: an.summary, detail: an.detail, risk: an.risk, family: an.family,
        glance: an.glance ? { ...an.glance, started: fmtDate(an.glance.started) } : null,
        causes: an.causes, matters: an.matters, watch: an.watch, dataUsed: an.dataUsed, shareText: an.shareText, notShared: an.notShared.map(k => M[k].name),
        match: { ...an.match, date: fmtDate(an.match.date, { weekday: 'short', month: 'short', day: 'numeric' }) },
        events: an.timeline.events.map(e => ({ date: fmtDate(e.date), title: e.title, detail: e.detail })),
        steps: an.steps.map(s => ({ id: s.id, text: s.text, detail: s.detail, why: s.why, recheck: s.recheck, owner: s.owner, inPlan: !!stepInPlan(p, s), dismissed: dismissed.includes(s.id) })),
        also: an.also.map(f => flagHeadline(p, f).title), planName: planName(p) });
    },
    addStep: (tid, pid, sid) => { const p = P(tid, pid), step = analysisFor(p).steps.find(s => s.id === sid); if (!step || stepInPlan(p, step)) return J(false);
      const plan = ensurePlan(p); plan.items.push({ id: 'i' + Date.now() + Math.random().toString(36).slice(2, 6), stepId: step.id, text: step.text, detail: step.detail, source: 'Agent analysis', added: nowStamp(), done: false, owner: step.owner || null, why: step.why || null, recheck: step.recheck || null, due: step.due || null });
      save(); return J(true) },
    dismissStep: (tid, pid, sid) => { (store.dismissed[pid] ||= []).push(sid); save(); return J(true) },
    plan: (tid, pid) => { const p = P(tid, pid), plan = getPlan(p); return J(plan ? { name: planName(p, plan), title: plan.title, goal: plan.goal || '', started: plan.started ? fmtDate(plan.started) : '', done: plan.done, total: plan.total,
      items: plan.items.map(i => ({ id: i.id, text: i.text, detail: i.detail || '', done: !!i.done, owner: i.owner ? ownerLabel(i.owner) : '', why: i.why || '', recheck: i.recheck || '', source: i.source || '' })) } : null) },
    toggleItem: (tid, pid, id, done) => { const plan = ensurePlan(P(tid, pid)), it = plan.items.find(i => i.id === id); if (it) { it.done = !!done; save() } return J(true) },
    logSession: (tid, pid, delta) => { const plan = ensurePlan(P(tid, pid)); plan.done = Math.max(0, Math.min(plan.total, plan.done + delta)); save(); return J(true) },
    addNote: (tid, pid, text) => { (store.notes[pid] ||= []).unshift({ author: 'Grace DiCicco · S&C coach (you)', date: nowStamp(), text, shared: false }); save(); return J(true) },
    review: (tid, pid) => { const p = P(tid, pid); store.reviewed[p.id] = { key: flags(p)[0].key, at: nowStamp() }; save(); return J(true) },
    requestShare: (tid, pid) => { store.shareRequests[pid] = nowStamp(); save(); return J(true) },
    reset: () => { store = blankStore(); syncedIds = new Set(); save(); clearCaches(); return J(true) },
    chatIntro: (tid, pid) => {
      const t = T(tid), p = pid ? P(tid, pid) : null, fl = p ? flags(p) : [];
      const intro = p ? (fl.length ? `I’m looking at ${p.name}. She has ${fl.length} metric${fl.length > 1 ? 's' : ''} outside her normal range, led by: ${flagShort(p, fl[0])}.` : `I’m looking at ${p.name}. Everything is within her normal range right now.`) : `I’m looking at ${teamLabel(t)}. ${t.players.filter(x => flags(x).length).length} players are flagged this week.`;
      const sugg = p ? (fl.length ? ['Why is she flagged?', 'What should I change this week?', 'How is her plan going?', 'Compare her to the team'] : ['How is she trending?', 'Is she ready to play?', 'How is her sleep?']) : ['Who should I check in with today?', 'Summarize team workload', 'How is team recovery?', 'Whose devices haven’t synced?'];
      return J({ intro, suggestions: sugg, label: p ? p.name : teamLabel(t) });
    },
    // Returns the model request and the rule-based answer. A player named in the question becomes the context.
    ask: (tid, pid, historyJSON, question) => {
      const ctx = { team: T(tid), player: pid ? P(tid, pid) : null };
      store.window = '7 days';
      const fallback = strip(agentAnswer(question, ctx).replace(/<div class="chat-actions">[\s\S]*$/, ''));
      return J({ playerId: ctx.player?.id || null, fallback, messages: chatMessages(ctx, JSON.parse(historyJSON), question) });
    },
  };
})();

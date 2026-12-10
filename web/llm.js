'use strict';
/*
 * SmartData Agent: live model.
 *
 * The Agent chat sends the question, the recent thread and a plain-text
 * snapshot of the athlete or team (contextFor) to Qwen4. Qwen4 runs on the
 * oMLX server on the "mbp" Mac and is shared on the tailnet with
 * "tailscale serve" at https://mbp.tailb2728e.ts.net/v1 (OpenAI-compatible).
 * When the model is not reachable, the chat falls back to the rule-based
 * answers in app.js.
 *
 * contextFor, chatMessages and AGENT_SYSTEM have no DOM code: the iOS app loads this file too.
 */

const LLM_DEFAULTS = { base: 'https://mbp.tailb2728e.ts.net/v1', model: 'Qwen4-35B-A3B-oQ4e-mtp' };
const LLM_KEY = 'smartdata-llm';

const AGENT_SYSTEM = [
  'You are the SmartData Agent. You help Grace DiCicco, the strength and conditioning coach for UVM Women’s Soccer, read athlete data.',
  'Answer only from the data in the snapshot below. If a number is not in the snapshot, or the athlete does not share it, say so. Do not make up numbers.',
  'Be short and direct: 1 to 4 sentences, or a short list of at most 5 items. Use plain text. You can use **bold** and lists that start with "- " or "1. ".',
  'Use the metric names and units from the snapshot. Flags are suggestions for staff to review, not diagnoses. For medical decisions, say the final call is the medical staff’s.',
  'All data is sample data for a prototype.',
].join('\n');

/** Plain-text snapshot of the player or team the chat is about. */
function contextFor(ctx) {
  const team = ctx.team, p = ctx.player, d = FLAG_WINDOW;
  const n1 = (k, v) => v == null ? 'n/a' : fmt(k, v);
  const lines = [`Today: ${fmtDate(TODAY, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}.`,
    `Flags compare the last ${FLAG_WINDOW} days with each athlete’s own normal (${fmtDate(SEASON_START)} – ${fmtDate(dateAt(NORMAL_DAYS - 1))}).`];
  const metricLine = (x, k) => {
    const m = M[k];
    if (x && !sharesKey(x, k)) return `- ${m.name}: not shared by ${x.first}`;
    const s = x ? playerStat(x, k, d) : teamStat(team, k, d);
    if (s.missing) return `- ${m.name}: no recent data`;
    const ts = x ? teamStat(team, k, d) : null;
    return `- ${m.name} (${m.unit}): ${n1(k, s.current)} vs. normal ${n1(k, s.normal)} (${s.text})${ts && !ts.missing ? `; team average ${n1(k, ts.current)}` : ''}`;
  };
  if (p) {
    const fl = flags(p), an = analysisFor(p), plan = getPlan(p), notes = (store.notes[p.id] || []).concat((p.seedNotes || []).map(([author, date, text]) => ({ author, date, text })));
    lines.push('', `ATHLETE: ${p.name}, #${p.number}, ${p.position}, ${p.year || ''}, ${team.level} team.`,
      `Status: ${p.status}${p.statusReason ? ` (${p.statusReason})` : ''}.${p.stale && !syncedIds.has(p.id) ? ` Her device has not synced since ${fmtDate(p.stale)}.` : ''}`);
    if (p.sharing?.hidden?.length) lines.push(`Not shared by her (do not guess these): ${p.sharing.hidden.map(k => M[k].name).join(', ')}.`);
    lines.push('', fl.length ? 'ACTIVE FLAGS:' : 'ACTIVE FLAGS: none. Every metric is inside her normal range.');
    for (const f of fl) { const h = flagHeadline(p, f); lines.push(`- ${h.title}. ${h.sub}${f.since ? ` Since ${fmtDate(f.since)}.` : ''}`) }
    if (an) {
      lines.push('', 'AGENT ANALYSIS:', `Summary: ${an.summary}`, `Detail: ${an.detail}`, `Risk (${an.risk.level}): ${an.risk.text}`);
      if (an.glance) lines.push(`Trend: ${an.glance.trendText}. Confidence: ${an.glance.confidence}. ${an.glance.confidenceWhy}`);
      lines.push('Possible causes:', ...an.causes.map(c => `- ${c.title} [${c.likelihood}]: ${c.evidence}`));
      lines.push('Recommended steps:', ...an.steps.map((s, i) => `${i + 1}. ${s.text} (${s.detail}). Owner: ${s.owner}. Why: ${s.why} Re-check: ${s.recheck}.`));
      lines.push(`Next match ${fmtDate(an.match.date, { weekday: 'short', month: 'short', day: 'numeric' })}: ${an.match.status}. ${an.match.text}`);
      lines.push('Watch for:', ...an.watch.map(w => `- ${w}`), `Why it matters: ${an.matters}`);
    }
    lines.push('', `METRICS (last ${d} days):`, ...METRICS.filter(m => m.key !== 'minutes').map(m => metricLine(p, m.key)));
    const mv = movement(p, d); if (mv) lines.push(`Movement split (${mv.side} leg share): running ${mv.running}%, cutting ${mv.cutting}%, decelerating ${mv.decel}%.`);
    if (plan) lines.push('', `PLAN: ${plan.title}${plan.goal ? ` (goal: ${plan.goal})` : ''}. ${plan.done} of ${plan.total} sessions done.`, ...plan.items.map(i => `- [${i.done ? 'x' : ' '}] ${i.text}${i.detail ? ` (${i.detail})` : ''}`));
    else lines.push('', 'PLAN: none yet.');
    if (notes.length) lines.push('', 'RECENT NOTES:', ...notes.slice(0, 4).map(n => `- ${n.date ? fmtDate(n.date) + ', ' : ''}${n.author || ''}: ${n.text}`));
  } else {
    const ps = team.players, out = ps.filter(x => x.status === 'Out'), mod = ps.filter(x => x.status === 'Modified');
    const fl = ps.filter(x => flags(x).length).sort(byConcern), stale = ps.filter(x => x.stale && !syncedIds.has(x.id));
    lines.push('', `TEAM: ${teamLabel(team)}. ${ps.length} players: ${ps.length - out.length - mod.length} full go, ${mod.length} modified, ${out.length} out.`);
    if (out.length || mod.length) lines.push(...out.concat(mod).map(x => `- ${x.name}: ${x.status} (${x.statusReason})`));
    lines.push('', fl.length ? 'FLAGGED PLAYERS (highest concern first):' : 'FLAGGED PLAYERS: none.');
    for (const x of fl) { const c = concernOf(x); lines.push(`- ${x.name} (#${x.number}, ${x.position}, ${x.status}): ${flags(x).map(f => flagHeadline(x, f).title).join('; ')}. Concern: ${c.level}.${isReviewed(x) ? ' Already reviewed.' : ''}`) }
    lines.push('', stale.length ? `DEVICES NOT SYNCED: ${stale.map(x => `${x.name} (last sync ${fmtDate(x.stale)})`).join(', ')}.` : 'DEVICES: all synced in the last 24 hours.');
    lines.push('', `TEAM AVERAGES (last ${d} days):`, ...METRICS.filter(m => m.key !== 'minutes').map(m => metricLine(null, m.key)));
    lines.push('', `ROSTER: ${ps.map(x => `${x.name} (#${x.number} ${x.pos})`).join(', ')}.`);
  }
  return lines.join('\n');
}

/** Messages for /v1/chat/completions: system + snapshot, the last turns, then the question. */
function chatMessages(ctx, history, question) {
  return [{ role: 'system', content: AGENT_SYSTEM + '\n\nSNAPSHOT\n' + contextFor(ctx) }]
    .concat(history.slice(-8))
    .concat({ role: 'user', content: question });
}

/** Light Markdown (bold, lists, paragraphs) to safe HTML. */
function mdLite(text) {
  const e = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const inline = s => e(s).replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
  const out = []; let list = null;
  const flush = () => { if (list) { out.push(`<${list.kind}>${list.items.join('')}</${list.kind}>`); list = null } };
  for (const raw of String(text).replace(/^#+\s*/gm, '').split('\n')) {
    const line = raw.trim(), ul = /^[-*•]\s+(.*)/.exec(line), ol = /^\d+[.)]\s+(.*)/.exec(line);
    const kind = ul ? 'ul' : ol ? 'ol' : null;
    if (list && list.kind !== kind && line) flush();
    if (kind) (list ||= { kind, items: [] }).items.push(`<li>${inline((ul || ol)[1])}</li>`);
    else if (line) out.push(`<p>${inline(line)}</p>`);
  }
  flush();
  return out.join('');
}

// ---------- browser client (the iOS app has its own) ----------
function llmConfig() {
  let saved = {}; try { saved = JSON.parse(localStorage.getItem(LLM_KEY)) || {} } catch { }
  // Served from the tailnet: the model is on the same origin, so there is no CORS.
  const base = saved.base || (typeof location !== 'undefined' && String(location.hostname).endsWith('.ts.net') ? location.origin + '/v1' : LLM_DEFAULTS.base);
  return { base, model: saved.model || LLM_DEFAULTS.model, off: !!saved.off };
}

/** Stream a reply. Calls onDelta(fullTextSoFar). Resolves the full text; throws if the model is not reachable. */
async function streamChat(messages, onDelta, { firstTokenMs = 30000 } = {}) {
  const cfg = llmConfig();
  if (cfg.off) throw new Error('Live model is off');
  const ctrl = new AbortController(); let timer = setTimeout(() => ctrl.abort(), firstTokenMs);
  try {
    const res = await fetch(cfg.base + '/chat/completions', {
      method: 'POST', signal: ctrl.signal, headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: cfg.model, messages, stream: true, temperature: 0.3, max_tokens: 600, chat_template_kwargs: { enable_thinking: false } }),
    });
    if (!res.ok || !res.body) throw new Error('Model error ' + res.status);
    const reader = res.body.getReader(), dec = new TextDecoder(); let buf = '', text = '';
    for (;;) {
      const { done, value } = await reader.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let i; while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line.startsWith('data:')) continue;
        const data = line.slice(5).trim(); if (data === '[DONE]') return text;
        let delta; try { delta = JSON.parse(data).choices?.[0]?.delta?.content } catch { }
        if (delta) { if (timer) { clearTimeout(timer); timer = null } text += delta; onDelta(text) }
      }
    }
    if (!text) throw new Error('Empty reply');
    return text;
  } finally { if (timer) clearTimeout(timer) }
}

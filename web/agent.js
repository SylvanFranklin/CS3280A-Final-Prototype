'use strict';
/*
 * SmartData Agent analysis engine.
 *
 * analysisFor(p) turns a flagged athlete's own numbers into a breakdown a
 * trainer can act on: how the problem developed, what is (and isn't) likely
 * causing it, why it matters, what to watch for, and recommended steps with
 * the reasoning behind each. Every sentence is built from her data and uses
 * conditionals, so the text never claims something the numbers don't show.
 *
 * Loaded after data.js and before app.js; it calls app.js helpers (flags,
 * getPlan, flagHeadline, movement, …) only at runtime.
 */

const UNIT_SHORT = { distance: 'mi', load: 'AU', hsr: 'yd', sprints: 'sprints', accel: 'accels/decels', peak: 'mph', minutes: 'min', z45: 'min', cmj: 'cm', recovery: '/100', readiness: '/100', sleep: 'hrs', hrv: 'ms', rhr: 'bpm' };
const CANT_CHECK = 'Can’t check';
const LIKELIHOOD_ORDER = { Likely: 0, Possible: 1, [CANT_CHECK]: 1.5, Unlikely: 2 };
const andList = a => a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a.at(-1)}`;
const RELATED = {
  balance: ['balance', 'imbalance', 'acwr', 'load', 'hsr'],
  recovery: ['hrv', 'rhr', 'recovery', 'sleep', 'load'],
  sleep: ['sleep', 'readiness', 'recovery', 'hrv', 'load'],
  workload: ['distance', 'hsr', 'load', 'acwr', 'hrv'],
  strength: ['cmj', 'peak', 'readiness', 'load', 'imbalance'],
};
const TIMELINE_DAYS = 42;

/** Format a value with a short unit, e.g. "57%", "46 ms", "6.0 hrs", "1.33×". */
function valText(k, v, side) {
  if (v == null || Number.isNaN(v)) return '—';
  if (k === 'balance') { const s = side || (v >= 50 ? 'left' : 'right'); return `${Math.round(s === 'left' ? v : 100 - v)}%` }
  if (k === 'imbalance') return `${Math.round(v)}%`;
  if (k === 'acwr') return `${v.toFixed(2)}×`;
  const u = UNIT_SHORT[k] || '';
  return u.startsWith('/') ? `${fmt(k, v)}${u}` : `${fmt(k, v)} ${u}`.trim();
}
const dayLabel = d => fmtDate(d, { weekday: 'short', month: 'short', day: 'numeric' });
const plusDays = n => dateAt(N_DAYS - 1 + n);
/** Next given weekday after "today" (0 = Sunday … 6 = Saturday). */
const nextWeekday = dow => plusDays(((dow - TODAY.getDay() + 7) % 7) || 7);
const familyOf = key => ['balance', 'imbalance'].includes(key) ? 'balance' : ['hrv', 'rhr', 'recovery', 'readiness'].includes(key) ? 'recovery' : key === 'sleep' ? 'sleep' : ['cmj', 'peak'].includes(key) ? 'strength' : 'workload';
const shortSource = k => M[k].kind === 'derived' ? 'GPS vest' : M[k].source.split(' (')[0];
/** Chip text ("↑ 60% vs. normal") as words for sentences ("up 60%"). */
const words = st => st.text.replace('↑ ', 'up ').replace('↓ ', 'down ').replace(' vs. normal', '').toLowerCase();
/**
 * Machine-readable due date (ISO, local midnight) for a step's re-check text, so the
 * dashboard's "This week" list can schedule it. Ongoing checks ("every morning") → null.
 */
const WEEKDAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
function dueFromRecheck(text) {
  if (!text) return null;
  const t = text.toLowerCase();
  const iso = d => new Date(d.getFullYear(), d.getMonth(), d.getDate()).toISOString();
  const m = text.match(/(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\w* (\d{1,2})/);
  if (m) return iso(new Date(TODAY.getFullYear(), 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(m[1]) / 3, +m[2]));
  if (/every|before every|once the physician/.test(t)) return null;
  const wd = WEEKDAYS.findIndex(w => new RegExp(`\\b${w}`).test(t));
  if (wd >= 0) return iso(nextWeekday(wd));
  if (/2 weeks|two weeks/.test(t)) return iso(plusDays(14));
  if (/end of the block/.test(t)) return iso(plusDays(21));
  if (/this week/.test(t)) return iso(plusDays(3));
  return null;
}
const trunc = (t, n = 110) => t.length > n ? t.slice(0, n - 1).trimEnd() + '…' : t;

function analysisFor(p) {
  const fl = flags(p); if (!fl.length) return null;
  const f = fl[0], k0 = f.key, first = p.first, plan = getPlan(p);
  const family = familyOf(k0);
  const S = k => playerStat(p, k, FLAG_WINDOW);
  const prevWeek = k => stat(seriesOf(p, k), k, FLAG_WINDOW, N_DAYS - 1 - FLAG_WINDOW);
  const pct = k => Math.abs(S(k).pct || 0).toFixed(0);
  const latest = k => { const s = seriesOf(p, k); for (let i = N_DAYS - 1; i >= 0; i--) if (s[i] != null) return s[i]; return null };
  const latestIdx = k => { const s = seriesOf(p, k); for (let i = N_DAYS - 1; i >= 0; i--) if (s[i] != null) return i; return -1 };
  const statusIdx = p.statusSince ? dayIndex(p.statusSince) : null;
  const flagIdx = f.since ? dayIndex(f.since) : N_DAYS - 1;
  const injuryFull = p.statusReason ? p.statusReason.split(' · ')[0] : null;
  const injury = injuryFull ? injuryFull.replace(/\s*\(.*?\)/g, '').toLowerCase() : null;
  const restriction = p.statusReason ? p.statusReason.split(' · ').slice(1).join(' · ') : '';
  const isOut = p.status === 'Out';
  const stale = p.stale && !syncedIds.has(p.id);
  const relevantNote = re => p.seedNotes.find(n => re.test(n[2]));
  const quoteNote = n => `${n[0]} note (${shortDate(n[1])}): “${n[2]}”`;
  const acwrNow = latest('acwr');
  const acwrAtFlag = seriesOf(p, 'acwr')[flagIdx];
  const nextThu = nextWeekday(4), nextWed = nextWeekday(3);
  const causes = [];
  const cause = (title, likelihood, evidence, key) => causes.push({ title, likelihood, evidence, key });
  // Data she keeps private: the Agent says what it could not check instead of guessing.
  const hid = k => !sharesKey(p, k);
  const notShared = WELLNESS_KEYS.filter(hid);
  const cant = (title, keys, extra = '') => cause(title, CANT_CHECK, `${first} doesn’t share her ${andList(keys.map(lname))}, so the Agent can’t check this.${extra ? ' ' + extra : ''}`, keys[0]);
  let summary, detail, matters, watch, steps, riskText, ask, owners, match;
  const nextMatch = [5, 0].map(nextWeekday).sort((x, y) => x - y)[0];

  // ---------- injury-risk: left / right balance ----------
  if (family === 'balance') {
    const bal = S('balance'), imb = S('imbalance'), mv = movement(p, FLAG_WINDOW);
    const side = mv.side, other = side === 'left' ? 'right' : 'left', Side = side[0].toUpperCase() + side.slice(1);
    const share = v => Math.round(side === 'left' ? v : 100 - v);
    const cur = share(bal.current), norm = share(bal.normal);
    let peak = cur;
    for (let i = flagIdx; i < N_DAYS; i++) { const v = stat(seriesOf(p, 'balance'), 'balance', 7, i).current; if (v != null) peak = Math.max(peak, share(v)) }
    const injSide = injury ? (/\bright\b/.test(injury) ? 'right' : /\bleft\b/.test(injury) ? 'left' : null) : null;
    // A 1-point change is within normal day-to-day noise, so only call it progress at 2+ points.
    const helping = plan && plan.started && dayIndex(plan.started) <= N_DAYS - 7 && peak - cur >= 2;
    const tooEarly = plan && !helping;

    summary = `${first} is putting extra load on her ${side} leg, mostly when she cuts and slows down.`;
    detail = `${injSide === other ? `This most likely comes from protecting her ${injury}. ` : ''}${helping ? `Her ${plan.title.toLowerCase()} is helping: her ${side}-leg share has come down from a peak of ${peak}% to ${cur}%. ` : tooEarly ? `It’s too early to tell whether her ${plan.title.toLowerCase()} is working: she’s done ${plan.done} of ${plan.total} sessions and her ${side}-leg share has barely moved (${peak}% at its peak, ${cur}% now). ` : ''}Hold her high-speed running at this week’s level while the ${other} side catches up.`;

    if (injSide === other && statusIdx != null && statusIdx <= flagIdx) cause(`Protecting her ${other}-side injury`, 'Likely', `The shift started ${flagIdx - statusIdx} days after her ${injury} (${shortDate(p.statusSince)}). Athletes often lean on the healthy leg without noticing.`, 'balance');
    else cause(`Pain or tightness on her ${other} side`, 'Possible', `There’s no ${other}-side injury on file, but a lasting shift from ${norm}% to ${cur}% usually has a cause. Worth asking her.`, 'balance');
    if (!imb.missing) {
      const gap = Math.round(imb.current), gapN = Math.round(imb.normal);
      if (imb.current >= 10) cause(`Her ${other} leg has lost strength`, 'Likely', `Her latest force-plate test (${shortDate(dateAt(latestIdx('imbalance')))}) shows a ${gap}% strength gap between her legs (her normal is ${gapN}%; 10% is the usual return-to-play line).`, 'imbalance');
      else if (imb.tone !== 'neutral') cause(`Her ${other} leg is getting weaker`, 'Possible', `The force-plate gap is ${gap}%, up from her normal of ${gapN}% but still under the 10% line.`, 'imbalance');
      else cause('A strength difference between her legs', 'Unlikely', `The force plates show a ${gap}% gap, close to her normal of ${gapN}%.`, 'imbalance');
    }
    if (acwrNow != null && acwrNow >= 1.3) cause('A jump in training load this week', 'Possible', `This week’s load is ${acwrNow.toFixed(2)}× her 4-week average (safe range 0.8–1.3×). Extra load makes an imbalance worse${acwrAtFlag != null && acwrAtFlag < 1.3 ? `, but the shift started before the load went up (on ${shortDate(f.since)} her ratio was ${acwrAtFlag.toFixed(2)}×), so it isn’t the root cause` : ''}.`, 'acwr');
    else if (acwrNow != null) cause('A jump in training load', 'Unlikely', `Her workload ratio is ${acwrNow.toFixed(2)}×, inside the 0.8–1.3× safe range.`, 'acwr');
    const hrv = S('hrv'), sl = S('sleep');
    const fk = ['hrv', 'sleep'].filter(hid);
    if (fk.length) cant('General fatigue', fk, fk.length === 2 ? '' : hid('hrv') ? `Her sleep is ${words(sl)}.` : `Her HRV is ${words(hrv)}.`);
    else if (hrv.tone !== 'bad' && hrv.tone !== 'watch' && sl.tone !== 'bad' && sl.tone !== 'watch') cause('General fatigue', 'Unlikely', `Her HRV (${valText('hrv', hrv.current)}) and sleep (${valText('sleep', sl.current)} a night) are both within her normal.`, 'hrv');
    else cause('General fatigue', 'Possible', `Her HRV is ${words(hrv)} and her sleep is ${words(sl)}, so tiredness may be adding to it.`, hrv.tone !== 'neutral' ? 'hrv' : 'sleep');

    ask = [`Any pain or tightness in her ${other} ${injury && /hamstring/.test(injury) ? 'hamstring' : 'leg'} when she sprints or cuts? Ask for a 0–10 rating.`, `Does her ${side} hip, knee or hamstring feel sore or tired after practice?`, `Is she favoring her ${other} side on purpose, or didn’t she notice?`];
    owners = ['Head coach + S&C coach', 'S&C coach', 'Athletic trainer'];
    match = isOut ? null : { status: 'Limited', tone: 'amber', text: `Available with a minutes cap (about 60). No extra sprint or finishing work after training.` };
    riskText = `Overload on her ${side} hamstring, knee and hip, the side doing the extra work`;
    matters = `When one leg does most of the work for weeks, that leg gets overloaded. The next injury usually shows up on the busy side (her ${side} hamstring, knee or hip), not the injured one. ${!imb.missing && imb.current >= 10 ? `Her ${Math.round(imb.current)}% strength gap is also over the 10% line many staff use before clearing a full return to play.` : 'A strength gap over 10% is also a common reason to hold back a full return to play.'}`;
    watch = [`${Side}-leg share goes above ${Math.max(60, cur + 3)}%`, `Force-plate strength gap goes above ${Math.max(15, Math.round(imb.current || 0) + 2)}%`, `Any new pain or tightness on her ${side} side → refer to the physio`];
    const hsrCap = Math.round((S('hsr').current || S('hsr').normal) / 10) * 10;
    steps = [
      ['Hold high-speed running at this week’s level', `Cap at about ${hsrCap} yd per session for the next 7 days`, acwrNow != null && acwrNow >= 1.2 ? `Keeps her total load from climbing while the ${other} leg catches up. Her workload ratio is already ${acwrNow.toFixed(2)}×.` : `Keeps her total load steady while the ${other} leg catches up.`, `Review ${dayLabel(plusDays(7))}`],
      [`Add ${other}-leg change-of-direction work`, `2× per week · 3 sets of 6 cuts per side, leading with the ${other} leg · about 15 min`, `Her imbalance is biggest when cutting (${mv.cutting}% on the ${side} leg) and decelerating (${mv.decel}%), so training the ${other} leg in exactly those movements targets the problem.`, 'Re-check after 4 sessions (about 2 weeks)'],
      [`Re-check left / right balance after ${shortDate(nextThu)}`, `Compare her balance after Thursday’s session. Goal: under ${norm + 3}% on the ${side} leg`, `Shows whether the plan is working before her load goes back up${helping ? `. Her ${side}-leg share has already come down from ${peak}% to ${cur}%` : '. Right now the change since her peak is too small to call'}.`, `Re-check ${dayLabel(nextThu)}`],
    ];
  }

  // ---------- recovery: HRV / resting HR / recovery score / readiness ----------
  else if (family === 'recovery') {
    const hrv = S('hrv'), rhr = S('rhr'), sl = S('sleep'), load = S('load');
    const rhrUp = Math.round((rhr.current || 0) - (rhr.normal || 0));
    const note = relevantNote(/midterm|exam|stress|sick|ill|family|travel/i);
    const illness = isOut && /ill|flu|sick|virus/i.test(p.statusReason || '');
    const lead = k0 === 'hrv' ? `Her HRV is ${pct('hrv')}% below her normal` : `Her ${lname(k0)} is ${pct(k0)}% ${f.diff > 0 ? 'above' : 'below'} her normal${hrv.missing ? '' : `, her HRV is ${hrv.dir === 'flat' ? 'steady' : `${hrv.dir} ${pct('hrv')}%`}`}`;
    const main = hrv.missing ? f : hrv, mainName = hrv.missing ? lname(k0) : 'HRV';
    summary = `${first}’s body isn’t recovering fully between sessions.`;
    detail = `${lead}${rhr.dir === 'up' ? ` and her resting heart rate is up ${rhrUp} bpm` : ''}${load.missing ? '' : `, while her training load is ${load.dir === 'flat' ? 'about the same' : words(load)}`}. ${illness ? `She’s currently out with ${injury}, which fits this pattern.` : 'That pattern usually points to stress, illness or poor sleep more than training.'}${note && !illness ? ` A staff note says: “${note[2]}”` : ''}`;

    if (illness) cause('Illness', 'Likely', `She’s been out with ${injury} since ${shortDate(p.statusSince)}${rhr.dir === 'up' ? `, and her resting heart rate is up ${rhrUp} bpm (${valText('rhr', rhr.current)} vs. ${valText('rhr', rhr.normal)} normal)` : ''}.`, rhr.dir === 'up' ? 'rhr' : k0);
    else if (note) cause('Stress outside soccer', 'Likely', `${quoteNote(note)} ${rhr.dir === 'up' ? `Her resting heart rate is up ${rhrUp} bpm` : `Her ${mainName} is ${words(main)}`}${load.dir === 'flat' ? ' while training is steady' : ''}.`, rhr.dir === 'up' ? 'rhr' : main.key);
    else if (rhr.dir === 'up') cause('Illness or life stress', 'Possible', `Her resting heart rate is up ${rhrUp} bpm (${valText('rhr', rhr.current)} vs. ${valText('rhr', rhr.normal)} normal), a common early sign of both.`, 'rhr');
    else cause('Illness or life stress', 'Possible', `Her ${mainName} is ${words(main)}; nothing in her training explains it.`, main.key);
    if (hid('sleep')) cant('Not enough sleep', ['sleep']);
    else if (sl.tone === 'bad') cause('Not enough sleep', 'Likely', `She’s averaging ${valText('sleep', sl.current)} a night vs. ${valText('sleep', sl.normal)} normally (${words(sl)}).`, 'sleep');
    else if (sl.tone === 'watch' || sl.dir === 'down') cause('Not enough sleep', 'Possible', `Her sleep is a little short: ${valText('sleep', sl.current)} vs. ${valText('sleep', sl.normal)} normally.`, 'sleep');
    else cause('Not enough sleep', 'Unlikely', `Her sleep is steady at ${valText('sleep', sl.current)} a night (normal ${valText('sleep', sl.normal)}).`, 'sleep');
    if (load.missing) cause('Too much training', 'Unlikely', `She hasn’t trained since ${shortDate(p.statusSince)}, so training load isn’t the cause.`, 'load');
    else if ((acwrNow != null && acwrNow > 1.3) || load.pct > 10) cause('Too much training', 'Possible', `Her load is ${words(load)} and her workload ratio is ${acwrNow != null ? acwrNow.toFixed(2) + '×' : 'unavailable'}.`, 'load');
    else cause('Too much training', 'Unlikely', `Her training load is ${load.dir === 'flat' ? 'steady' : words(load)} (${valText('load', load.current)} vs. ${valText('load', load.normal)} per session)${acwrNow != null ? ` and her workload ratio is ${acwrNow.toFixed(2)}×` : ''}.`, 'load');

    ask = ['How is she sleeping, and how stressed does she feel (classes, exams, life)?', 'Any cold or flu symptoms: sore throat, fever, unusual tiredness?', 'How hard did yesterday’s session feel on a 0–10 effort scale?'];
    owners = isOut ? ['Athletic trainer', 'Athletic trainer', 'S&C coach'] : ['Head coach', 'Athletic trainer', 'Athletic trainer'];
    match = isOut ? null : { status: 'Decide Friday morning', tone: 'amber', text: `Play if ${hrv.missing ? 'her readiness is above 65' : `her HRV is back above about ${Math.round(hrv.normal * 0.85)} ms`} and she says she feels OK. Otherwise use her off the bench.` };
    riskText = isOut ? 'Relapse if she returns before her body has recovered' : 'Getting sick or picking up a soft-tissue strain if training stays hard';
    matters = `${hrv.missing ? 'Recovery' : 'HRV'} that stays low${rhr.dir === 'up' ? ' alongside a rising resting heart rate' : ''} means her body is under more stress than it can absorb. Training hard through that tends to bring on illness or soft-tissue injuries, and performance drops.${isOut ? ' Coming back too fast after illness is a common cause of relapse.' : ''}`;
    watch = [hrv.missing ? 'Readiness stays under 65 for 3 more days' : `HRV stays below ${Math.round(hrv.normal * 0.8)} ms for 3 more days`, rhr.missing ? null : `Resting heart rate goes above ${Math.round(rhr.normal + 8)} bpm`, 'Fever, sore throat or unusual tiredness → refer to the team physician'].filter(Boolean);
    steps = isOut ? [
      rhr.missing ? ['Hold return to training until her readiness is back in her normal range', `Her normal is about ${fmt('readiness', S('readiness').normal)} / 100. Check each morning`, 'She doesn’t share her resting heart rate, so her morning check-in is the best signal. Returning too early raises the chance of relapse.', 'Check every morning']
        : ['Hold return to training until resting HR is back in her normal range', `Her normal is about ${fmt('rhr', rhr.normal)} bpm. Check each morning`, `Her resting heart rate is still ${valText('rhr', rhr.current)}; returning while it’s high raises the chance of relapse.`, 'Check every morning'],
      ['Check in on symptoms, sleep and appetite', 'Quick message or call · log it as a note', 'The wearable can’t tell you how she feels. Symptoms decide when she’s ready.', `Check in ${dayLabel(plusDays(1))}`],
      ['Plan a 3-day graded return once cleared', 'Day 1 easy 20 min · Day 2 normal training without sprints · Day 3 full', 'A gradual return keeps her workload ratio from spiking after time off.', 'Once the physician clears her'],
    ] : [
      ['Reduce Thursday’s session volume by 20%', 'Keep intensity the same, cut reps and minutes · revisit after 3 days', `Gives her body room to recover without losing fitness. ${load.dir === 'flat' ? 'Her load hasn’t changed, so the extra stress is coming from elsewhere and rest is the quickest lever.' : `Her load is ${words(load)}, so easing it helps directly.`}`, `Re-check ${dayLabel(nextThu)}`],
      [`Check in with ${first} about sleep, stress and illness`, '5-minute conversation before Wednesday’s session · log it as a note', `${note ? `A staff note mentions “${note[2]}” ` : ''}The data points to something outside training, and only she can tell you what it is.`, 'Before Wednesday’s session'],
      hrv.missing ? ['Re-check her readiness in 3 days', 'If it is still well below her normal, refer her to the team physician', 'She doesn’t share her HRV, so her morning check-in is the best signal. It usually bounces back within a few days once the stress eases.', `Re-check ${dayLabel(plusDays(3))}`]
        : [rhr.missing ? 'Re-check HRV in 3 days' : 'Re-check HRV and resting HR in 3 days', 'If HRV is still 20%+ below normal, refer her to the team physician', 'HRV usually bounces back within a few days once the stress eases. If it doesn’t, something else is going on.', `Re-check ${dayLabel(plusDays(3))}`],
    ];
  }

  // ---------- sleep ----------
  else if (family === 'sleep') {
    const sl = S('sleep'), rd = S('readiness'), rhr = S('rhr'), load = S('load');
    const lost = Math.max(0, sl.normal - sl.current);
    const note = relevantNote(/midterm|exam|stress|schedule|travel|class/i);
    summary = `${first} is sleeping about ${lost.toFixed(1)} hours less per night than usual${rd.dir === 'down' ? ', and her readiness is slipping' : ''}.`;
    detail = `She has averaged ${valText('sleep', sl.current)} over the last ${FLAG_WINDOW} days vs. her normal of ${valText('sleep', sl.normal)}. Short sleep for more than a week slows recovery and raises injury risk.${note ? ` A staff note says: “${note[2]}”` : ''}`;

    if (note) cause('Schedule or stress outside soccer', 'Likely', quoteNote(note), 'sleep');
    else cause('Schedule or stress outside soccer', 'Possible', `Nothing in her training explains the drop. Worth asking about classes, travel or screens before bed.`, 'sleep');
    if (p.status === 'Modified' && statusIdx != null && Math.abs(statusIdx - flagIdx) <= 10) cause(`Discomfort from her ${injury}`, 'Possible', `She’s been modified since ${shortDate(p.statusSince)}, around when her sleep dropped. Pain can make it hard to sleep.`, 'sleep');
    if (hid('rhr')) cant('Getting sick', ['rhr']);
    else if (rhr.dir === 'up' && rhr.tone !== 'neutral') cause('Getting sick', 'Possible', `Her resting heart rate is up (${valText('rhr', rhr.current)} vs. ${valText('rhr', rhr.normal)} normal).`, 'rhr');
    else cause('Getting sick', 'Unlikely', `Her resting heart rate is steady at ${valText('rhr', rhr.current)}, so illness is less likely.`, 'rhr');
    if (!load.missing && (load.pct > 10 || (acwrNow != null && acwrNow > 1.3))) cause('Training load', 'Possible', `Her load is ${words(load)}; hard sessions can disrupt sleep.`, 'load');
    else if (!load.missing) cause('Training load', 'Unlikely', `Her training load is ${load.dir === 'flat' ? 'steady' : words(load)} (${valText('load', load.current)} vs. ${valText('load', load.normal)} per session).`, 'load');

    ask = ['What time is she going to bed and waking up on school days?', 'Is anything keeping her up: classes, stress, pain, screens?', 'How rested does she feel at practice, from 1 to 5?'];
    owners = ['Athletic trainer', 'S&C coach', 'S&C coach'];
    match = isOut ? null : { status: 'Available', tone: 'green', text: `Check her readiness that morning. If it’s under 65, limit her minutes.` };
    riskText = 'Slower recovery, and a higher chance of injury the longer short sleep continues';
    matters = `Sleep is when muscles repair. Athletes who sleep less than 8 hours a night have been found to be about 1.7× more likely to get injured (Milewski et al., 2014). ${first} is averaging ${valText('sleep', sl.current)}.`;
    watch = ['Sleep stays under 7 hrs a night for another week', `Readiness drops below 65${rd.current != null ? ` (now ${valText('readiness', rd.current)})` : ''}`, 'She mentions trouble falling or staying asleep → refer to the team physician'];
    steps = [
      [`Sleep check-in with ${first}`, 'Ask about schedule, stress and screens · log it as a note', load.dir === 'flat' || load.missing ? 'Her training hasn’t changed, so the cause is most likely outside soccer.' : 'Finds out whether the cause is training or something outside soccer.', 'This week'],
      ['Move her morning lift to the afternoon', 'For the next 2 weeks', 'Gives her a chance at 1–2 more hours of sleep on lift days.', `Review ${dayLabel(plusDays(14))}`],
      ['Watch her readiness before each session', 'If readiness is under 65, switch her to a light day', 'Catches bad nights before they turn into a bad session.', 'Before every session'],
    ];
  }

  // ---------- strength & power ----------
  else if (family === 'strength') {
    const cmj = S('cmj'), rd = S('readiness'), hrv = S('hrv'), load = S('load');
    const tests = seriesOf(p, 'cmj').map((v, i) => [i, v]).filter(([, v]) => v != null);
    const last3 = tests.slice(-3).map(([, v]) => v);
    const allLow = last3.length === 3 && last3.every(v => v < cmj.normal * 0.93);
    const beforeStatus = statusIdx != null ? tests.filter(([i]) => i < statusIdx).at(-1) : null;
    const dropBefore = beforeStatus ? (1 - beforeStatus[1] / cmj.normal) * 100 : 0;
    const backIssue = /back/i.test(p.statusReason || '');
    summary = `${first}’s jump height has dropped ${pct('cmj')}%, a sign of neuromuscular fatigue or lost strength.`;
    detail = `Her countermovement jump was ${valText('cmj', latest('cmj'))} on her latest test vs. ${valText('cmj', cmj.normal)} normally.${injury ? ` She’s currently modified for ${injury}${restriction ? ` (${restriction})` : ''}, which may be limiting her lifting.` : ''}`;

    if (p.status === 'Modified' && statusIdx != null && statusIdx <= flagIdx) cause('Less heavy lifting while modified', 'Likely', `She’s been modified for ${injury} since ${shortDate(p.statusSince)}${restriction ? ` (${restriction})` : ''}.${dropBefore > 5 ? ` Her jump was already down ${dropBefore.toFixed(0)}% before that, so it isn’t the only cause.` : ''}`, 'cmj');
    if (rd.dir === 'down' || hrv.dir === 'down') cause('Neuromuscular fatigue', ['bad', 'watch'].includes(rd.tone) || ['bad', 'watch'].includes(hrv.tone) ? 'Likely' : 'Possible', `${rd.dir === 'down' ? `Morning readiness is down (${valText('readiness', rd.current)} vs. ${valText('readiness', rd.normal)})` : `Readiness is steady (${valText('readiness', rd.current)})`}${hrv.dir === 'down' ? ` and HRV is ${words(hrv)}` : ''}.`, rd.dir === 'down' ? 'readiness' : 'hrv');
    else if (hid('hrv')) cause('Neuromuscular fatigue', 'Unlikely', `Her readiness (${valText('readiness', rd.current)}) is within her normal. She doesn’t share her HRV, so this rests on her morning check-in alone.`, 'readiness');
    else cause('Neuromuscular fatigue', 'Unlikely', `Her readiness (${valText('readiness', rd.current)}) and HRV (${valText('hrv', hrv.current)}) are within her normal.`, 'readiness');
    if (allLow) cause('A bad testing day', 'Unlikely', `Her last 3 tests were all low (${last3.map(v => fmt('cmj', v)).join(', ')} cm), so this is a real trend, not one off day.`, 'cmj');
    else cause('A bad testing day', 'Possible', `Only her most recent test${last3.length ? ` (${valText('cmj', last3.at(-1))})` : ''} is clearly low; one bad day is possible.`, 'cmj');
    if (!load.missing && load.pct > 10) cause('Too much training', 'Possible', `Her load is ${words(load)}.`, 'load');
    else if (!load.missing) cause('Too much training', 'Unlikely', `Her training load is ${load.dir === 'flat' ? 'steady' : words(load)} (${valText('load', load.current)} vs. ${valText('load', load.normal)} per session).`, 'load');

    ask = [backIssue ? 'Is her back still tight when she lifts or bends?' : 'Any pain when she lifts or jumps?', 'Do her legs feel heavy or slow in sprints?', 'How is she sleeping and recovering between sessions?'];
    owners = ['S&C coach', 'S&C coach', 'S&C coach'];
    match = isOut ? null : { status: 'Limited', tone: 'amber', text: 'Available. Keep her out of extra sprint work, and plan to sub her if she looks a step slow.' };
    riskText = 'A hamstring strain if she sprints at full speed while fatigued';
    matters = 'A drop in jump height usually means her muscles and nervous system are fatigued or detrained, even if she feels fine. Sprinting at full speed in that state raises the risk of a hamstring strain.';
    watch = [`Next jump test comes in below ${fmt('cmj', (latest('cmj') || cmj.current) - 1)} cm`, backIssue ? 'Back tightness comes back during lifting → refer to the physio' : 'Any pain during lifting → refer to the physio', 'Readiness under 65 on a sprint day'];
    steps = [
      ['Retest on force plates Wednesday', 'Countermovement jump, 3 trials · compare to her normal', `Confirms whether the drop is real${allLow ? ' (her last 3 tests were all low)' : ''} and gives a fresh baseline.`, `Retest ${dayLabel(nextWed)}`],
      ['Cut plyometric volume by a third', 'For 2 weeks · keep the quality reps, drop the volume', 'Less jumping lets her recover while she keeps her skill work.', `Review ${dayLabel(plusDays(14))}`],
      [backIssue ? 'Add a 3-week strength block once her back is cleared' : 'Add a 3-week strength block', '2× per week · hinge and squat focus', `Rebuilds force production. Her jump is ${pct('cmj')}% below her normal.`, 'Retest at the end of the block'],
    ];
  }

  // ---------- workload ----------
  else {
    const wkeys = fl.filter(x => x.category === 'Workload' && x.key !== 'acwr').map(x => x.key);
    const mainK = wkeys[0] || k0, hsr = S('hsr'), hrv = S('hrv'), rd = S('readiness'), mins = S('minutes');
    const note = relevantNote(/called up|varsity|extra|camp|position/i);
    // Distance on regular training days only (no matches, no light days) — separates "more minutes" from "more training".
    const typedMean = (from, to) => { const s = seriesOf(p, 'distance'), v = []; for (let i = from; i <= to; i++) if (dayType(i) === 'train' && s[i] != null) v.push(s[i]); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null };
    const trainNow = typedMean(N_DAYS - FLAG_WINDOW, N_DAYS - 1), trainNorm = typedMean(0, NORMAL_DAYS - 1);
    const trainUp = trainNow && trainNorm ? (trainNow / trainNorm - 1) * 100 : 0;
    summary = `${first}’s workload has climbed fast: ${lname(mainK)} is up ${pct(mainK)}% vs. her normal.`;
    detail = `Big jumps in running volume over a few weeks are linked to soft-tissue injuries, especially hamstrings. ${acwrNow != null ? (acwrNow > 1.3 ? `Her workload ratio is ${acwrNow.toFixed(2)}×, a spike compared with her past month.` : `Her workload ratio is ${acwrNow.toFixed(2)}×, so the increase has built up gradually.`) : ''}${note ? ` A staff note says: “${note[2]}”` : ''}`;

    if (note) cause('Training with a new group', 'Likely', `${quoteNote(note)} Her load is ${words(S('load'))}.`, 'load');
    if (trainUp >= 15) cause('More running in training', 'Likely', `On regular training days she’s covering ${valText('distance', trainNow)} vs. ${valText('distance', trainNorm)} normally (+${trainUp.toFixed(0)}%).`, 'distance');
    else if (trainNow != null) cause('More running in training', 'Unlikely', `On regular training days she’s covering ${valText('distance', trainNow)}, close to her normal ${valText('distance', trainNorm)}.`, 'distance');
    if (!mins.missing && mins.normal > 0) {
      if (mins.pct > 15) cause('More match minutes', 'Likely', `She’s averaging ${valText('minutes', mins.current)} per match vs. ${valText('minutes', mins.normal)} normally.`, 'minutes');
      else cause('More match minutes', 'Unlikely', `Her match minutes are ${mins.dir === 'flat' ? 'steady' : words(mins)} (${valText('minutes', mins.current)} vs. ${valText('minutes', mins.normal)}).`, 'minutes');
    }
    const tired = x => (x.tone === 'bad' || x.tone === 'watch') && x.dir === 'down';
    if (hid('hrv')) { if (tired(rd)) cause('Fatigue building up', 'Possible', `Her readiness is ${words(rd)}. She doesn’t share her HRV, so her morning check-in is the only sign.`, 'readiness'); else cant('Fatigue building up', ['hrv'], `Her readiness (${valText('readiness', rd.current)}) is within her normal.`) }
    else if (!tired(hrv) && !tired(rd)) cause('Fatigue building up', 'Unlikely', `Her HRV (${valText('hrv', hrv.current)}) and readiness (${valText('readiness', rd.current)}) are within her normal, so her body is coping so far.`, 'hrv');
    else cause('Fatigue building up', 'Possible', `Her HRV is ${words(hrv)} and her readiness is ${words(rd)}.`, tired(hrv) ? 'hrv' : 'readiness');

    ask = ['How hard are sessions feeling this week on a 0–10 effort scale?', 'Any tightness in her hamstrings, groin or calves?', 'Is she doing extra running or training on her own?'];
    owners = ['Head coach', 'S&C coach', 'S&C coach'];
    match = isOut ? null : { status: 'Limited', tone: 'amber', text: 'Available. Plan to sub her around 60–70 minutes and skip extra conditioning this week.' };
    riskText = 'A soft-tissue strain (hamstrings, groin, calves) as her load keeps climbing';
    matters = `Sharp increases in running load are one of the strongest warning signs for soft-tissue injuries. Research on workload ratios found injury risk climbs when this week’s load spikes well above what an athlete is used to, especially above about 1.5× (Gabbett, 2016).${acwrNow != null ? ` Her ratio is ${acwrNow.toFixed(2)}× right now${acwrNow <= 1.3 ? ', so the concern is the size of the total increase rather than a one-week spike' : ''}.` : ''}`;
    watch = ['Workload ratio goes above 1.5×', `High-speed running goes above ${Math.round((hsr.current || hsr.normal) * 1.1 / 10) * 10} yd per session`, 'Any hamstring, groin or calf tightness → pull her from sprint work'];
    steps = [
      ['Cap high-speed running near her normal', `About ${Math.round(hsr.normal / 10) * 10} yd per session for the next week`, hsr.dir === 'up' ? `Her high-speed running is ${pct('hsr')}% above normal. Bringing it back toward ${valText('hsr', hsr.normal)} removes the riskiest part of the increase.` : 'High-speed running is the part of her load most linked to hamstring strains, so it’s the first thing to cap.', `Re-check ${dayLabel(plusDays(7))}`],
      ['Add a recovery day after Friday’s match', 'Pool or bike, 20–30 min, no running', 'Breaks up back-to-back hard days so her body can absorb the extra load.', 'After Friday’s match'],
      ['Re-check her workload ratio next Tuesday', 'Target 0.8–1.3×', 'Confirms her load is settling instead of continuing to climb.', `Re-check ${dayLabel(plusDays(7))}`],
    ];
  }

  causes.sort((a, b) => LIKELIHOOD_ORDER[a.likelihood] - LIKELIHOOD_ORDER[b.likelihood]);

  // ---------- at a glance ----------
  const level = concernOf(p).level; // shared with the dashboard and Flags page (app.js)
  const risk = { level, text: riskText };

  const prim = S(k0), prev = prevWeek(k0), m0 = M[k0];
  let trend = 'steady';
  if (prim.current != null && prev.current != null) {
    const delta = prim.current - prev.current;
    // Changes smaller than her normal day-to-day noise are 'holding steady', not progress.
    const tiny = k0 === 'acwr' ? 0.1 : m0.flag?.pts ? 2 : Math.max(Math.abs(prim.normal) * 0.04, (prim.spread || 0) * 0.6);
    if (Math.abs(delta) >= tiny) {
      const worse = m0.risk === 'both' ? Math.abs(prim.current - prim.normal) > Math.abs(prev.current - prim.normal) : m0.risk === 'up' ? delta > 0 : delta < 0;
      trend = worse ? 'worse' : 'better';
    }
  }
  const side0 = k0 === 'balance' ? (prim.current >= 50 ? 'left' : 'right') : null;
  const tv = v => valText(k0, v, side0);
  const onLeg = side0 ? ` on her ${side0} leg` : '';
  const trendText = prev.current == null ? `Now ${tv(prim.current)}${onLeg}` : trend === 'worse' ? `Getting worse: ${tv(prev.current)} the week before → ${tv(prim.current)} this week${onLeg}` : trend === 'better' ? `Improving: ${tv(prev.current)} the week before → ${tv(prim.current)} this week${onLeg}` : `Holding steady at ${tv(prim.current)}${onLeg} (${tv(prev.current)} the week before)`;

  // Confidence: how many independent data sources back this up, and is the data complete?
  const supportKeys = new Set(fl.map(x => x.key).concat(causes.filter(c => c.likelihood === 'Likely').map(c => c.key)));
  const sources = [...new Set([...supportKeys].map(shortSource))];
  const usedNote = causes.some(c => c.likelihood === 'Likely' && /note \(/.test(c.evidence));
  if (usedNote) sources.push('Staff notes');
  const s0 = seriesOf(p, k0), recent = s0.slice(N_DAYS - FLAG_WINDOW);
  const expected = recent.filter((_, j) => { const i = N_DAYS - FLAG_WINDOW + j, t = dayType(i); return m0.kind === 'daily' || (m0.kind === 'session' && t !== 'off') || (m0.kind === 'test' && dateAt(i).getDay() === 3) || (m0.kind === 'derived') || (m0.kind === 'match' && t === 'match') }).length;
  const have = recent.filter(v => v != null).length;
  let confidence, confidenceWhy;
  if (stale) { confidence = 'Low'; confidenceWhy = `Her wearable hasn’t synced since ${shortDate(p.stale)}, so the last ${N_DAYS - 1 - dayIndex(p.stale)} days are missing.` }
  else if (expected && have / expected < 0.6) { confidence = 'Low'; confidenceWhy = `Only ${have} of ${expected} expected readings came in this week.` }
  else if (sources.length >= 2) { confidence = 'High'; confidenceWhy = `${sources.length} independent sources agree: ${sources.join(', ')}.` }
  else { confidence = 'Medium'; confidenceWhy = `Based on one data source (${sources[0] || shortSource(k0)}); nothing else contradicts it.` }
  const unchecked = causes.filter(c => c.likelihood === CANT_CHECK).length;
  if (unchecked) { if (confidence === 'High') confidence = 'Medium'; confidenceWhy += ` ${unchecked === 1 ? 'One possible cause' : `${unchecked} possible causes`} couldn’t be checked because ${first} doesn’t share that data.` }
  const glance = { started: f.since || null, daysAgo: f.since ? N_DAYS - 1 - dayIndex(f.since) : null, trend, trendText, confidence, confidenceWhy };

  // ---------- timeline (last 6 weeks of the primary metric) ----------
  const tStart = N_DAYS - TIMELINE_DAYS, ev = [];
  const valAt = i => stat(s0, k0, 7, i).current;
  if (statusIdx != null && statusIdx >= tStart) ev.push({ i: statusIdx, title: isOut ? 'Ruled out' : 'Moved to modified training', detail: p.statusReason, prio: 2 });
  if (f.since) ev.push({ i: flagIdx, title: 'Flag raised', detail: `${m0.name} moved outside her normal range (7-day average ${tv(valAt(flagIdx))}${onLeg})`, prio: 3 });
  if (plan?.started && dayIndex(plan.started) >= tStart && dayIndex(plan.started) < N_DAYS - 1) ev.push({ i: dayIndex(plan.started), title: `${plan.title} started`, detail: plan.items[0]?.text || plan.goal || '', prio: 2 });
  // Peak of the 7-day average in the risky direction, if it isn't simply "today".
  if (f.since && m0.risk) {
    let best = null;
    for (let i = flagIdx; i < N_DAYS; i++) {
      const v = valAt(i); if (v == null) continue;
      const score = m0.risk === 'both' ? Math.abs(v - prim.normal) : m0.risk === 'up' ? v : -v;
      if (!best || score > best.score) best = { i, v, score };
    }
    if (best && best.i < N_DAYS - 3 && best.i > flagIdx + 2) ev.push({ i: best.i, title: 'Peak', detail: `7-day average reached ${tv(best.v)}${onLeg}`, prio: 1 });
  }
  p.seedNotes.filter(n => dayIndex(n[1]) >= tStart).sort((a, b) => dayIndex(b[1]) - dayIndex(a[1])).slice(0, 2)
    .forEach(n => ev.push({ i: dayIndex(n[1]), title: `${n[0]} note`, detail: trunc(n[2]), prio: 0 }));
  ev.push({ i: N_DAYS - 1, title: 'Today', detail: `${tv(prim.current)}${onLeg} vs. her normal of ${tv(prim.normal)}`, prio: 4 });
  while (ev.length > 6) { const low = ev.reduce((m, e) => e.prio < m.prio || (e.prio === m.prio && e.i < m.i) ? e : m); ev.splice(ev.indexOf(low), 1) }
  ev.sort((a, b) => a.i - b.i || a.prio - b.prio);
  const events = ev.map((e, j) => ({ i: e.i, n: j + 1, date: dateAt(e.i), title: e.title, detail: e.detail }));

  // ---------- data used ----------
  const lastN = (k, n) => seriesOf(p, k).slice(N_DAYS - n).filter(v => v != null).length;
  const sessions = lastN('load', FLAG_WINDOW), nights = Math.max(...WELLNESS_KEYS.map(k => lastN(k, FLAG_WINDOW))), tests = lastN('cmj', 28);
  const parts = [];
  if (sessions) parts.push(`${sessions} training session${sessions === 1 ? '' : 's'} (GPS, insoles and heart rate)`);
  if (nights) parts.push(`${nights} night${nights === 1 ? '' : 's'} of wearable data`);
  const dataUsed = `${parts.length ? parts.join(' and ') + ` from the last ${FLAG_WINDOW} days` : 'No recent session data'}${tests ? `, plus ${tests} force-plate test${tests === 1 ? '' : 's'} from the last 4 weeks` : ''}.${notShared.length ? ` Not shared by ${first}: ${andList(notShared.map(lname))}.` : ''}`;

  const stepObjs = steps.map(([text, detail, why, recheck], i) => ({ id: `${family}-${i}`, text, detail, why, recheck, owner: owners?.[i] || 'S&C coach', due: dueFromRecheck(recheck) }));
  if (isOut) match = { status: 'Not available', tone: 'red', text: p.statusReason };
  match.date = nextMatch;
  const headline = flagHeadline(p, f);
  const top = causes[0];
  const shareText = [
    `SmartData: ${p.name} (#${p.number}, ${p.position}, ${p.status})`,
    `Flag: ${headline.title}. ${headline.sub}`,
    `Risk: ${risk.text}`,
    `Summary: ${summary}`,
    top ? `Most likely cause: ${top.title}. ${top.evidence}` : '',
    notShared.length ? `Not shared by ${first} (not used): ${andList(notShared.map(lname))}` : '',
    'Recommended next steps:',
    `Next match (${dayLabel(nextMatch)}): ${match.status}. ${match.text}`,
    ...stepObjs.map((s, i) => `${i + 1}. [${s.owner}] ${s.text} (${s.detail})`),
    'Watch for:',
    ...watch.map(w => `- ${w}`),
    `(Last ${FLAG_WINDOW} days vs. her normal. Generated ${fmtDate(TODAY)} by the SmartData Agent; please review before acting.)`,
  ].filter(Boolean).join('\n');

  return {
    flag: f, also: fl.slice(1), family, headline, summary, detail, risk, glance,
    timeline: { key: k0, days: TIMELINE_DAYS, events }, causes, matters, watch,
    related: RELATED[family], steps: stepObjs, dataUsed, shareText, ask, match, notShared,
  };
}

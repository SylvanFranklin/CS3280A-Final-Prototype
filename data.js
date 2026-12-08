'use strict';
/*
 * SmartData sample data engine.
 *
 * Every athlete gets her own deterministic, day-by-day season of data
 * (Aug 10 – Nov 3, 2026) generated from a seed of her name, so the numbers
 * are stable across reloads but differ between players. Flags are not
 * hard-coded: they are computed by comparing each athlete's last 7 days to
 * her own normal range (her first six weeks of the season). A few athletes
 * have scripted "storylines" (an injury compensation, poor sleep, etc.) that
 * push their data outside that range, which is what makes them get flagged.
 */

// ---------- dates ----------
const DAY = 86400000;
const SEASON_START = new Date(2026, 7, 10); // Mon Aug 10, 2026
const TODAY = new Date(2026, 10, 3);         // Tue Nov 3, 2026 (demo "today")
const N_DAYS = Math.round((TODAY - SEASON_START) / DAY) + 1;
const NORMAL_DAYS = 42;                       // Aug 10 – Sep 20 defines each athlete's normal
const FLAG_WINDOW = 7;                        // flags compare the last 7 days to normal
// Built from calendar parts (not ms) so the Nov 1 daylight-saving change doesn't shift days.
const dateAt = i => new Date(SEASON_START.getFullYear(), SEASON_START.getMonth(), SEASON_START.getDate() + i);
// 'YYYY-MM-DD' strings are read as local dates (new Date('2026-10-21') would be UTC and show as Oct 20 in the US).
const toDate = d => typeof d === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(d) ? new Date(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) : new Date(d);
const dayIndex = d => Math.round((toDate(d) - SEASON_START) / DAY);
const fmtDate = (d, opts = { month: 'short', day: 'numeric' }) => toDate(d).toLocaleDateString('en-US', opts);
// Weekly rhythm: Monday off, Friday + Sunday matches, Thursday + Saturday lighter pre-match days.
const dayType = i => {
  const w = dateAt(i).getDay();
  return w === 1 ? 'off' : (w === 5 || w === 0) ? 'match' : (w === 4 || w === 6) ? 'light' : 'train';
};

// ---------- seeded random ----------
function hash(s) { let h = 1779033703 ^ s.length; for (let i = 0; i < s.length; i++) { h = Math.imul(h ^ s.charCodeAt(i), 3432918353); h = h << 13 | h >>> 19 } return h >>> 0 }
function rng(seed) { let a = hash(seed); return () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296 } }
function gauss(r) { return Math.sqrt(-2 * Math.log(r() || 1e-9)) * Math.cos(2 * Math.PI * r()) }

// ---------- metrics ----------
// risk: which direction of change is concerning ('up' | 'down' | 'both')
// good: which direction is an improvement (or null)
// flag: how far from normal before SmartData flags it (pct, or pts for point-based metrics)
// source: where the number comes from (shown in help + trend detail)
const METRICS = [
  { key: 'distance', name: 'Total distance', group: 'Workload & intensity', unit: 'mi / session', dp: 1, kind: 'session', risk: 'up', good: null, flag: { pct: 20 }, source: 'GPS vest', about: 'Total distance covered per training session or match, from her GPS vest.' },
  { key: 'load', name: 'Player load', group: 'Workload & intensity', unit: 'AU / session', dp: 0, kind: 'session', risk: 'up', good: null, flag: { pct: 20 }, source: 'GPS vest (accelerometer)', about: 'An accelerometer-based score of total body stress in a session (arbitrary units). Big jumps over a short period are linked to soft-tissue injury.' },
  { key: 'hsr', name: 'High-speed running', group: 'Workload & intensity', unit: 'yd / session', dp: 0, kind: 'session', risk: 'up', good: null, flag: { pct: 25 }, source: 'GPS vest', about: 'Yards covered above 15 mph. This is the workload most closely linked to hamstring strains.' },
  { key: 'sprints', name: 'Sprints', group: 'Workload & intensity', unit: 'per session', dp: 0, kind: 'session', risk: 'up', good: null, flag: { pct: 30 }, source: 'GPS vest', about: 'Number of efforts above 18 mph.' },
  { key: 'accel', name: 'Accels / decels', group: 'Workload & intensity', unit: 'per session', dp: 0, kind: 'session', risk: 'up', good: null, flag: { pct: 25 }, source: 'GPS vest', about: 'Hard speed-ups and slow-downs (above 3 m/s²). Cutting and decelerating put high load on knees and hamstrings.' },
  { key: 'peak', name: 'Peak speed', group: 'Workload & intensity', unit: 'mph', dp: 1, kind: 'session', risk: 'down', good: 'up', flag: { pct: 8 }, source: 'GPS vest', about: 'Fastest speed reached in a session. A drop can be an early sign of fatigue or protecting an injury.' },
  { key: 'minutes', name: 'Minutes played', group: 'Workload & intensity', unit: 'min / match', dp: 0, kind: 'match', risk: null, good: null, flag: null, source: 'Match records', about: 'Minutes played per match. Players with fewer minutes may need top-up conditioning to stay match-fit.' },
  { key: 'z45', name: 'Time in Z4–Z5', group: 'Workload & intensity', unit: 'min / session', dp: 0, kind: 'session', risk: 'up', good: null, flag: { pct: 30 }, source: 'Heart-rate strap', about: 'Minutes above 80% of max heart rate.' },
  { key: 'balance', name: 'Left / right balance', group: 'Injury risk', unit: '% of load on left leg', dp: 0, kind: 'session', risk: 'both', good: null, flag: { pts: 4 }, source: 'Insole load sensors', about: 'How much of her total load each leg takes. Most athletes sit close to 50 / 50. A lasting shift can mean she is protecting an injury on the other side.' },
  { key: 'imbalance', name: 'Leg strength gap', group: 'Injury risk', unit: '% left vs. right', dp: 0, kind: 'test', risk: 'up', good: 'down', flag: { pts: 5, abs: 10 }, source: 'Force plates (Wednesday testing)', about: 'Difference in force between legs on the weekly force-plate test. Gaps above 10% are a common return-to-play red line.' },
  { key: 'acwr', name: 'Workload ratio', group: 'Injury risk', unit: '7-day ÷ 28-day load', dp: 2, kind: 'derived', risk: 'up', good: null, flag: { above: 1.35, below: 0.7 }, source: 'Calculated from player load', about: 'This week’s load compared with the past four weeks. 0.8–1.3× is the usual safe range; spikes above that raise injury risk.' },
  { key: 'cmj', name: 'Jump height (CMJ)', group: 'Strength & power', unit: 'cm', dp: 1, kind: 'test', risk: 'down', good: 'up', flag: { pct: 10 }, source: 'Force plates (Wednesday testing)', about: 'Countermovement jump height. A drop usually means neuromuscular fatigue or lost strength.' },
  { key: 'recovery', name: 'Recovery score', group: 'Recovery & readiness', unit: '/ 100', dp: 0, kind: 'daily', risk: 'down', good: 'up', flag: { pct: 12 }, source: 'Wearable (overnight)', about: 'Overnight recovery score combining HRV, resting heart rate and sleep.' },
  { key: 'readiness', name: 'Readiness', group: 'Recovery & readiness', unit: '/ 100', dp: 0, kind: 'daily', risk: 'down', good: 'up', flag: { pct: 12 }, source: 'Morning wellness check-in', about: 'Self-reported morning readiness (soreness, mood, energy).' },
  { key: 'sleep', name: 'Sleep', group: 'Recovery & readiness', unit: 'hrs / night', dp: 1, kind: 'daily', risk: 'down', good: 'up', flag: { pct: 10 }, source: 'Wearable (overnight)', about: 'Hours asleep per night.' },
  { key: 'hrv', name: 'HRV', group: 'Recovery & readiness', unit: 'ms', dp: 0, kind: 'daily', risk: 'down', good: 'up', flag: { pct: 20 }, source: 'Wearable (overnight)', about: 'Heart-rate variability. Falling HRV over several days means her body is not recovering between sessions.' },
  { key: 'rhr', name: 'Resting heart rate', group: 'Recovery & readiness', unit: 'bpm', dp: 0, kind: 'daily', risk: 'up', good: 'down', flag: { pct: 8 }, source: 'Wearable (overnight)', about: 'Resting heart rate. A rise of a few beats can signal fatigue, illness or stress.' },
];
const M = Object.fromEntries(METRICS.map(m => [m.key, m]));
const GROUPS = ['Workload & intensity', 'Injury risk', 'Strength & power', 'Recovery & readiness'];
const CATEGORY = { 'Workload & intensity': 'Workload', 'Injury risk': 'Injury', 'Strength & power': 'Strength', 'Recovery & readiness': 'Recovery' };

// ---------- rosters ----------
const POS = { GK: 'Goalkeeper', D: 'Defender', M: 'Midfielder', F: 'Forward' };
const VARSITY = [
  ['Maya Abernathy', 'M', 18, 'Junior'], ['Quinn Archer', 'F', 25, 'Sophomore'], ['Talia Brennan', 'M', 27, 'Senior'], ['Hannah Brooks', 'GK', 1, 'Senior'],
  ['Josie Calder', 'GK', 21, 'Freshman'], ['Uma Castellanos', 'D', 28, 'Sophomore'], ['Kayla Desrosiers', 'M', 16, 'Junior'], ['Jordan Ellis', 'M', 8, 'Senior'],
  ['Lena Fischer', 'D', 22, 'Junior'], ['Willa Greer', 'F', 29, 'Freshman'], ['Amelia Hall', 'F', 9, 'Senior'], ['Zoe Hartley', 'M', 13, 'Sophomore'],
  ['Paige Holloway', 'M', 24, 'Freshman'], ['Sadie Kowalski', 'GK', 30, 'Sophomore'], ['Kenzie Laurent', 'F', 17, 'Junior'], ['Ava Lindqvist', 'M', 14, 'Senior'],
  ['Sofia Marchetti', 'F', 11, 'Junior'], ['Isla Montgomery', 'F', 7, 'Sophomore'], ['Ella Nakano', 'M', 12, 'Junior'], ['Amelia Nedo', 'D', 4, 'Senior'],
  ['Riley Okafor', 'D', 5, 'Junior'], ['Amélie Poulain', 'M', 10, 'Senior'], ['Delaney Price', 'F', 19, 'Freshman'], ['Nora Quinlan', 'F', 20, 'Sophomore'],
  ['Carmen Reyes', 'D', 2, 'Junior'], ['Tess Saamber', 'D', 3, 'Freshman'], ['Olivia Saenz', 'D', 23, 'Sophomore'], ['Avery Till', 'M', 6, 'Junior'],
  ['Rosa Valdez', 'D', 26, 'Senior'], ['Gwen Whitfield', 'D', 15, 'Freshman'],
];
const JV = [
  ['Brynn Tasker', 'M', 8, 'Freshman'], ['Cora Lindell', 'F', 9, 'Freshman'], ['Darcy Whelan', 'D', 4, 'Sophomore'], ['Eden Morrow', 'GK', 1, 'Freshman'],
  ['Fiona Ashby', 'M', 14, 'Freshman'], ['Gemma Rourke', 'D', 3, 'Sophomore'], ['Harper Vance', 'F', 11, 'Freshman'], ['Iris Delacroix', 'M', 6, 'Freshman'],
  ['Juniper Oakes', 'D', 5, 'Freshman'], ['Kira Santos', 'F', 17, 'Sophomore'], ['Lucy Ferrante', 'M', 10, 'Freshman'], ['Mara Ostrowski', 'M', 16, 'Sophomore'],
  ['Nell Haverford', 'D', 2, 'Freshman'], ['Opal Kerrigan', 'F', 19, 'Freshman'], ['Piper Lund', 'M', 12, 'Freshman'], ['Rae Castell', 'D', 15, 'Sophomore'],
  ['Sloane Barrett', 'GK', 21, 'Freshman'], ['Tamsin Holt', 'F', 7, 'Freshman'], ['Vera Quist', 'M', 13, 'Freshman'], ['Wren Albrecht', 'D', 22, 'Sophomore'],
  ['Yara Monteiro', 'F', 18, 'Freshman'], ['Zara Kemp', 'M', 20, 'Freshman'],
];

// Status and storylines. ramp(metric, from, to, amount, how): linearly moves the
// metric by `amount` (fraction for 'mul', absolute for 'add') between two dates, then holds.
const r = (metric, from, to, amount, how = 'mul') => ({ metric, from: dayIndex(from), to: dayIndex(to), amount, how });
const STORIES = {
  'Amelia Hall': {
    primary: 'balance', status: 'Modified', since: '2026-10-06', reason: 'Right hamstring strain (grade 1) · cleared for modified training',
    ramps: [r('balance', '2026-10-08', '2026-10-21', 8.5, 'add'), r('balance', '2026-10-21', '2026-11-03', -1.6, 'add'), r('imbalance', '2026-10-08', '2026-10-22', 10, 'add'),
      r('load', '2026-10-06', '2026-10-08', -0.25), r('load', '2026-10-27', '2026-10-28', 0.8), r('hsr', '2026-10-06', '2026-10-08', -0.35), r('hsr', '2026-10-27', '2026-10-28', 0.3),
      r('peak', '2026-10-06', '2026-10-08', -0.05), r('accel', '2026-10-27', '2026-10-28', 0.1)],
    plan: { title: 'Strength plan', goal: 'Rebuild right-leg strength after her hamstring strain and bring her left / right balance back near 51%.', started: '2026-10-21', done: 4, total: 9,
      items: [['Unilateral strength block: single-leg RDL and split squats, right-side emphasis', '3× per week · 3 sets of 8 per side'], ['Nordic hamstring curls (assisted)', '2× per week · 3 sets of 5']] },
    notes: [['Grace DiCicco · S&C coach', '2026-10-28', 'Started unilateral plan, right-side focus. Re-check L/R balance in two weeks.'], ['Head coach', '2026-10-26', 'Limit high-speed reps Thursday; keep her under 60 min this weekend.']],
  },
  'Riley Okafor': {
    primary: 'balance', status: 'Modified', since: '2026-10-10', reason: 'Left ankle sprain · taping, no restrictions on running',
    ramps: [r('balance', '2026-10-12', '2026-10-30', -7, 'add'), r('imbalance', '2026-10-12', '2026-10-28', 7, 'add'), r('accel', '2026-10-10', '2026-10-12', -0.12)],
    notes: [['Athletic trainer', '2026-10-11', 'Grade 1 left ankle sprain in Friday’s match. Taping for practice.']],
  },
  'Jordan Ellis': {
    primary: 'hrv', ramps: [r('hrv', '2026-10-06', '2026-11-01', -0.36), r('rhr', '2026-10-10', '2026-11-01', 0.11), r('sleep', '2026-10-12', '2026-11-01', -0.07), r('readiness', '2026-10-15', '2026-11-01', -0.14), r('recovery', '2026-10-12', '2026-11-01', -0.15)],
    notes: [['Head coach', '2026-10-30', 'Said she has three midterms next week.']],
  },
  'Hannah Brooks': {
    status: 'Modified', since: '2026-10-20', reason: 'Wrist contusion · no diving in training',
    ramps: [r('sleep', '2026-10-15', '2026-10-25', -0.19), r('readiness', '2026-10-18', '2026-10-28', -0.09), r('recovery', '2026-10-18', '2026-10-28', -0.08)],
  },
  'Sofia Marchetti': { ramps: [r('distance', '2026-10-06', '2026-10-27', 0.3), r('hsr', '2026-10-06', '2026-10-27', 0.32), r('load', '2026-10-06', '2026-10-27', 0.22), r('sprints', '2026-10-13', '2026-10-27', 0.2)] },
  'Kenzie Laurent': {
    status: 'Modified', since: '2026-10-14', reason: 'Low back tightness · no heavy loaded lifts',
    ramps: [r('cmj', '2026-10-01', '2026-10-29', -0.14), r('peak', '2026-10-10', '2026-10-29', -0.04), r('readiness', '2026-10-10', '2026-10-29', -0.05)],
  },
  'Amélie Poulain': {
    status: 'Out', since: '2026-10-27', reason: 'Illness (flu) · return expected after medical clearance',
    ramps: [r('recovery', '2026-10-20', '2026-11-01', -0.22), r('sleep', '2026-10-22', '2026-11-01', -0.08), r('rhr', '2026-10-22', '2026-11-01', 0.1), r('hrv', '2026-10-22', '2026-11-01', -0.16)],
  },
  'Talia Brennan': { status: 'Out', since: '2026-09-02', reason: 'ACL reconstruction · out for season' },
  'Willa Greer': { status: 'Out', since: '2026-10-24', reason: 'Right ankle sprain (grade 2) · re-evaluate Nov 7' },
  'Ella Nakano': { status: 'Out', since: '2026-10-30', reason: 'Concussion protocol · step 2 of 6' },
  'Rosa Valdez': { status: 'Out', since: '2026-10-17', reason: 'Stress reaction, left foot · boot for 3 weeks' },
  'Josie Calder': { status: 'Modified', since: '2026-10-22', reason: 'Finger sprain · taped, no restrictions on lifting' },
  'Ava Lindqvist': { status: 'Modified', since: '2026-10-25', reason: 'Quad tightness · capped at 60 min' },
  'Olivia Saenz': { status: 'Modified', since: '2026-10-19', reason: 'Returning from shin splints · 75% running volume' },
  // A device that hasn't synced: her last 3 days are missing until the trainer retries the sync.
  'Maya Abernathy': { stale: '2026-10-31' },
  // JV
  'Brynn Tasker': { ramps: [r('sleep', '2026-10-18', '2026-10-30', -0.17), r('readiness', '2026-10-20', '2026-10-30', -0.1)] },
  'Mara Ostrowski': { ramps: [r('load', '2026-10-27', '2026-10-28', 0.55), r('distance', '2026-10-27', '2026-10-28', 0.35), r('hsr', '2026-10-27', '2026-10-28', 0.4)], notes: [['JV coach', '2026-10-27', 'Called up to train with varsity this week.']] },
  'Opal Kerrigan': { status: 'Out', since: '2026-10-21', reason: 'Hamstring strain (grade 1) · re-evaluate Nov 10' },
  'Rae Castell': { status: 'Modified', since: '2026-10-29', reason: 'Ankle soreness · no sprint work' },
};

const BASE = { // [field player mean, spread between players, goalkeeper mean]
  distance: [4.0, 0.35, 2.3], load: [480, 45, 300], hsr: [480, 70, 120], sprints: [11, 2.5, 2], accel: [50, 5, 30], peak: [17.2, 0.7, 14.6],
  z45: [20, 3.5, 8], balance: [50.5, 0.9, 50.5], imbalance: [4, 1.3, 4], cmj: [30, 2.6, 33], recovery: [78, 4, 78], readiness: [80, 4, 80],
  sleep: [7.8, 0.35, 7.8], hrv: [66, 11, 66], rhr: [52, 3.5, 52],
};
const NOISE = { distance: .05, load: .05, hsr: .09, sprints: .11, accel: .06, peak: .02, z45: .1, balance: [0.7], imbalance: [0.7], cmj: .02, recovery: .05, readiness: .05, sleep: .055, hrv: .06, rhr: .025 };
const MATCH_MULT = { distance: 1.2, load: 1.25, hsr: 1.35, sprints: 1.4, accel: 1.15, z45: 1.4, peak: 1.02 };
const LIGHT_MULT = { distance: 0.75, load: 0.7, hsr: 0.6, sprints: 0.6, accel: 0.8, z45: 0.6, peak: 0.97 };

function buildPlayer(row, teamId, idx) {
  const [name, pos, num, year] = row;
  const story = STORIES[name] || {};
  const R = rng(name);
  const gk = pos === 'GK';
  const id = name.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, '-');
  const starter = !gk ? R() < 0.55 : num === 1;
  const p = {
    id, name, first: name.split(' ')[0], last: name.split(' ').at(-1), teamId, pos, position: POS[pos], number: num, year,
    status: story.status || 'Full go', statusSince: story.since || null, statusReason: story.reason || null,
    stale: story.stale || null, primary: story.primary || null, series: {}, plan: story.plan || null, seedNotes: story.notes || [],
  };
  const outFrom = p.status === 'Out' ? dayIndex(p.statusSince) : Infinity;
  const base = {};
  for (const k in BASE) base[k] = (gk ? BASE[k][2] : BASE[k][0]) + gauss(R) * BASE[k][1];
  base.imbalance = Math.abs(base.imbalance);
  base.minutes = gk ? (starter ? 90 : 0) : starter ? 68 + R() * 20 : 18 + R() * 30;
  const adjust = (k, i) => {
    let mul = 1, add = 0;
    for (const s of story.ramps || []) if (s.metric === k && i >= s.from) {
      const f = Math.min(1, (i - s.from) / Math.max(1, s.to - s.from));
      if (s.how === 'mul') mul += s.amount * f; else add += s.amount * f;
    }
    return [mul, add];
  };
  for (const m of METRICS) {
    if (m.kind === 'derived') continue;
    const k = m.key, vals = new Array(N_DAYS).fill(null);
    let ar = 0;
    for (let i = 0; i < N_DAYS; i++) {
      ar = 0.75 * ar + gauss(R) * 0.012;
      const t = dayType(i);
      if (m.kind === 'session' && (t === 'off' || i >= outFrom)) continue;
      if (m.kind === 'match') { if (t !== 'match' || i >= outFrom || !base.minutes) continue; vals[i] = Math.max(0, Math.min(90, Math.round(base.minutes + gauss(R) * 9))); continue }
      if (m.kind === 'test' && (dateAt(i).getDay() !== 3 || i >= outFrom)) continue;
      const [mul, add] = adjust(k, i);
      const nz = NOISE[k];
      let v = Array.isArray(nz) ? base[k] + gauss(R) * nz[0] : base[k] * (1 + ar + gauss(R) * nz);
      if (m.kind === 'session') v *= (t === 'match' ? MATCH_MULT[k] : t === 'light' ? LIGHT_MULT[k] : 1) ?? 1;
      v = v * mul + add;
      vals[i] = Math.max(0, v);
    }
    p.series[k] = vals;
  }
  // Workload ratio: 7-day load ÷ 28-day weekly average (rest days count as zero load).
  const load = p.series.load, acwr = new Array(N_DAYS).fill(null);
  for (let i = 27; i < N_DAYS; i++) {
    let a = 0, c = 0;
    for (let j = i - 27; j <= i; j++) { c += load[j] || 0; if (j > i - 7) a += load[j] || 0 }
    if (c > 0 && i < outFrom) acwr[i] = a / (c / 4);
  }
  p.series.acwr = acwr;
  // Heart-rate zones for each session, derived from time in Z4–Z5.
  p.zones = i => {
    const z45 = p.series.z45[i]; if (z45 == null) return null;
    const zr = rng(name + i), total = dayType(i) === 'match' ? Math.max(40, p.series.minutes[i] || 60) + 15 : 75;
    const z5 = Math.round(z45 * (0.22 + zr() * 0.1)), z4 = Math.round(z45) - z5, rest = Math.max(20, total - z4 - z5);
    const z3 = Math.round(rest * 0.38), z2 = Math.round(rest * 0.36);
    return [rest - z3 - z2, z2, z3, z4, z5];
  };
  return p;
}

const TEAMS = [
  { id: 'varsity', name: "UVM Women's Soccer", level: 'Varsity', coach: 'Head coach: Kate Morrow', players: VARSITY.map((r, i) => buildPlayer(r, 'varsity', i)), lastSync: 'Today, 7:12 AM' },
  { id: 'jv', name: "UVM Women's Soccer", level: 'JV', coach: 'JV coach: Sam Ortiz', players: JV.map((r, i) => buildPlayer(r, 'jv', i)), lastSync: 'Today, 7:10 AM' },
];

// ---------- analytics ----------
const mean = a => { const v = a.filter(x => x != null); return v.length ? v.reduce((s, x) => s + x, 0) / v.length : null };
const sd = a => { const v = a.filter(x => x != null), m = mean(v); return v.length > 1 ? Math.sqrt(v.reduce((s, x) => s + (x - m) ** 2, 0) / (v.length - 1)) : 0 };
const WINDOWS = { '7 days': 7, '28 days': 28, 'Season': N_DAYS };

// syncedIds: players whose stale device has been re-synced in this browser.
// Data sharing (athlete consent). Team equipment (GPS vests, heart-rate straps, insoles, force plates)
// is collected at practice under the team's data agreement. Overnight wearable data (sleep, HRV, resting
// HR, recovery) comes from the athlete's own device, so it is opt-in: she chooses whether staff see it.
const WELLNESS_KEYS = ['recovery', 'sleep', 'hrv', 'rhr'];
const NOT_SHARING_WELLNESS = new Set(['paige-holloway', 'nora-quinlan', 'gwen-whitfield', 'harper-vance', 'tamsin-holt']);
// Athletes choose per data type. These two share part of their overnight data, and both are flagged,
// so the Agent analysis shows what it can and cannot check.
const PARTIAL_SHARING = { 'jordan-ellis': ['sleep', 'recovery'], 'sofia-marchetti': ['hrv', 'rhr', 'recovery'] };
for (const t of TEAMS) for (const [i, p] of t.players.entries()) {
  const r = rng(p.id + ':sharing');
  const hidden = NOT_SHARING_WELLNESS.has(p.id) ? [...WELLNESS_KEYS] : PARTIAL_SHARING[p.id] || [];
  p.sharing = {
    hidden,                                             // wearable metrics she keeps private
    wellness: !hidden.length ? 'all' : hidden.length === WELLNESS_KEYS.length ? 'none' : 'some',
    agreed: dateAt(Math.floor(r() * 5)),               // signed the team data agreement in preseason
    lastOpened: N_DAYS - 1 - Math.floor(r() * (i % 4 === 0 ? 9 : 3)), // last time she opened her athlete view
  };
}
const sharesKey = (p, key) => !p.sharing.hidden.includes(key);
let syncedIds = new Set();
function lastDataDay(p) { return p.stale && !syncedIds.has(p.id) ? dayIndex(p.stale) : N_DAYS - 1 }
function seriesOf(p, key) {
  const s = p.series[key], end = lastDataDay(p);
  if (!sharesKey(p, key)) return s.map(() => null);   // she hasn't shared it, so staff never receive it
  return s.map((v, i) => i > end ? null : v);
}
function teamSeries(team, key) {
  const live = team.players;
  return Array.from({ length: N_DAYS }, (_, i) => mean(live.map(p => seriesOf(p, key)[i])));
}

/** Compare a metric's recent window with the athlete's normal (first 6 weeks). */
function stat(series, key, days, end = N_DAYS - 1) {
  const m = M[key];
  const normalVals = series.slice(0, NORMAL_DAYS);
  const recentVals = series.slice(Math.max(0, end + 1 - days), end + 1);
  const normal = mean(normalVals), spread = sd(normalVals);
  // The workload ratio is already a rolling 7-day ÷ 28-day measure, so use its latest value rather than averaging it again.
  let current = mean(recentVals);
  if (key === 'acwr') { const r = recentVals.filter(v => v != null); current = r.length ? r[r.length - 1] : null }
  let latestIdx = -1; for (let i = end; i >= 0; i--) if (series[i] != null) { latestIdx = i; break }
  const latest = latestIdx >= 0 ? series[latestIdx] : null;
  if (current == null || normal == null) return { key, normal, spread, current: null, latest, latestIdx, missing: true, tone: 'neutral', text: 'No recent data' };
  const pts = m.flag && (m.flag.pts != null);
  const diff = current - normal, pct = normal ? diff / normal * 100 : 0;
  const size = key === 'acwr' ? null : pts ? Math.abs(diff) : Math.abs(pct);
  const dir = key === 'acwr' ? (current > 1.3 ? 'up' : current < 0.8 ? 'down' : 'flat') : size < (pts ? 1 : 3) ? 'flat' : diff > 0 ? 'up' : 'down';
  // How far outside normal, as a fraction of the flag threshold (1 = flag level).
  let severity = 0;
  if (m.flag) {
    if (key === 'acwr') severity = current > 1 ? Math.max(0, (current - 1) / (m.flag.above - 1)) : Math.max(0, (1 - current) / (1 - m.flag.below));
    else if (m.risk === 'both' || m.risk === dir) severity = size / (m.flag.pts ?? m.flag.pct);
    if (m.flag.abs && current >= m.flag.abs) severity = Math.max(severity, current / m.flag.abs);
  }
  let tone = 'neutral';
  if (severity >= 1) tone = 'bad'; else if (severity >= 0.5) tone = 'watch'; else if (dir !== 'flat' && dir === m.good) tone = 'good';
  let text;
  if (key === 'acwr') text = `${current.toFixed(2)}× · ${current > 1.3 ? 'above' : current < 0.8 ? 'below' : 'within'} 0.8–1.3`;
  else if (dir === 'flat') text = 'Steady vs. normal';
  else if (pts) text = `${diff > 0 ? '↑' : '↓'} ${Math.abs(diff).toFixed(0)} pts vs. normal`;
  else text = `${diff > 0 ? '↑' : '↓'} ${Math.abs(pct).toFixed(0)}% vs. normal`;
  return { key, normal, spread, current, latest, latestIdx, diff, pct, dir, severity, tone, text };
}
const playerStat = (p, key, days) => stat(seriesOf(p, key), key, days);

/** Flags: every metric whose last 7 days are outside the athlete's normal. */
function flagsFor(p) {
  const out = [];
  for (const m of METRICS) {
    if (!m.flag) continue;
    const s = playerStat(p, m.key, FLAG_WINDOW);
    if (s.missing || s.severity < 1) continue;
    // When did the 7-day average first cross the line?
    let since = null;
    const series = seriesOf(p, m.key);
    for (let i = NORMAL_DAYS; i < N_DAYS; i++) {
      const w = stat(series, m.key, FLAG_WINDOW, i);
      if (!w.missing && w.severity >= 1) { if (since == null) since = i } else since = null;
    }
    out.push({ ...s, metric: m, category: CATEGORY[m.group], since: since != null ? dateAt(since) : null });
  }
  out.sort((a, b) => (b.key === p.primary) - (a.key === p.primary) || b.severity - a.severity);
  return out;
}

const fmt = (key, v) => {
  if (v == null) return '—';
  if (key === 'balance') return `${Math.round(v)} / ${100 - Math.round(v)}`;
  if (key === 'acwr') return `${v.toFixed(2)}×`;
  return v.toFixed(M[key].dp);
};

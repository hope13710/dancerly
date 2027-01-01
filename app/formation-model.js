// Formations: the data and the geometry behind them. No DOM here.
//
// A project's plan (formation_plans, migration 086):
//   stage   { half: 4, depth: 5 }   x runs -half..half (0 is center), y runs 0 (the front, the audience) to depth
//   spots   [{ id, number, color, member_id, name }]   a member, or a named or open place ("Spot 3")
//   scenes  [{ id, at, hold, label, pos: { [spotId]: { x, y } } }]
//           at: when the formation is reached, in seconds of the choreo video; hold: how long it stays.
//           The move to the next formation is the gap between them.
// Counts come from the choreo video's tempo and count 1 ({ bpm, start }, set in Practice), as everywhere else.

export const uid = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`);

// Dancer colors: distinct in hue and in lightness (so they still differ for color-blind eyes), each with a number.
export const PALETTE = ['#7b6cff', '#3b9eff', '#13b5ad', '#f0609e', '#e8b007', '#f27a2e', '#2fbf5b', '#b072f5', '#e5484d', '#5bc0eb', '#a3a83a', '#8e96a3'];
export const GRID = 0.5; // snap step, in stage units

export const clampTo = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const snap = (v, step = GRID) => Math.round(v / step) * step;
// A spot's name: its member's, the name typed for it, or "Spot 3".
export const spotLabel = (s, names = {}) => (s.member_id && names[s.member_id]) || (s.name && s.name.trim()) || `Spot ${s.number}`;

// ---------- Presets ----------
// Each returns n points in stage units, centered on the stage, front (y small) toward the audience.
const spread = (n, gap = 1) => Array.from({ length: n }, (_, i) => (i - (n - 1) / 2) * gap);
const rows = (counts, gapX = 1, gapY = 1, y0) => {
  const out = [];
  const total = counts.length;
  const start = y0 ?? 2.5 - ((total - 1) * gapY) / 2;
  counts.forEach((c, r) => spread(c, gapX).forEach((x) => out.push({ x, y: start + r * gapY })));
  return out;
};
const gapFor = (n, width = 7.5) => Math.min(1, width / Math.max(1, n - 1));

export const PRESETS = [
  { id: 'line', name: 'Line', make: (n) => spread(n, gapFor(n)).map((x) => ({ x, y: 2.5 })) },
  {
    id: 'rows', name: 'Two rows',
    // Staggered ("windows"): the back row stands in the gaps of the front row, so every face is seen.
    make: (n) => {
      const front = Math.ceil(n / 2), back = n - front;
      const g = gapFor(front, 7) * 1.0;
      return [...spread(front, g).map((x) => ({ x, y: 2 })), ...spread(back, g).map((x) => ({ x, y: 3 }))];
    }
  },
  { id: 'v', name: 'V', make: (n) => spread(n, gapFor(n)).map((x, i) => ({ x, y: 1.5 + Math.abs(i - (n - 1) / 2) * (3 / Math.max(1, n - 1)) * 1.4 })) },
  { id: 'a', name: 'Inverted V', make: (n) => spread(n, gapFor(n)).map((x, i) => ({ x, y: 3.6 - Math.abs(i - (n - 1) / 2) * (3 / Math.max(1, n - 1)) * 1.4 })) },
  {
    id: 'tri', name: 'Triangle',
    // Point at the front, widening toward the back: the center dancer leads.
    make: (n) => { const c = []; let left = n, k = 1; while (left > 0) { c.push(Math.min(k, left)); left -= k; k += 1; } return rows(c, 1, 1); }
  },
  {
    id: 'itri', name: 'Inverted triangle',
    make: (n) => { const c = []; let left = n, k = 1; while (left > 0) { c.push(Math.min(k, left)); left -= k; k += 1; } return rows(c.reverse(), 1, 1); }
  },
  {
    id: 'circle', name: 'Circle',
    make: (n) => { const r = Math.max(1, Math.min(2.2, n * 0.28)); return Array.from({ length: n }, (_, i) => { const a = Math.PI / 2 + (i / n) * Math.PI * 2; return { x: r * Math.cos(a), y: 2.5 - r * Math.sin(a) * 0.9 }; }); }
  },
  {
    id: 'semi', name: 'Semicircle',
    // Open to the audience, so everyone faces front.
    make: (n) => { const r = Math.min(3.5, Math.max(1.5, n * 0.45)); return Array.from({ length: n }, (_, i) => { const a = n === 1 ? Math.PI / 2 : Math.PI - (i / (n - 1)) * Math.PI; return { x: r * Math.cos(a), y: 1.2 + r * Math.sin(a) * 0.75 }; }); }
  },
  { id: 'diag', name: 'Diagonal', make: (n) => spread(n, gapFor(n, 6)).map((x, i) => ({ x, y: 1 + (i / Math.max(1, n - 1)) * 3 })) },
  {
    id: 'diamond', name: 'Diamond',
    // Rows of 1, 2 … m … 2, 1 (m² spots), filled front to back and trimmed to n.
    make: (n) => {
      let m = 1;
      while (m * m < n) m += 1;
      const seq = [...Array.from({ length: m }, (_, i) => i + 1), ...Array.from({ length: m - 1 }, (_, i) => m - 1 - i)];
      const counts = [];
      let left = n;
      for (const c of seq) { if (left <= 0) break; counts.push(Math.min(c, left)); left -= c; }
      return rows(counts, 1, 0.75);
    }
  }
];

// Fit points inside the stage (keeps a margin), then snap them to the grid without stacking two on one spot.
export function fitToStage(points, stage) {
  const margin = 0.5;
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...ys) - Math.min(...ys);
  const k = Math.min(1, (stage.half * 2 - margin * 2) / (w || 1), (stage.depth - margin * 2) / (h || 1));
  const cx = (Math.max(...xs) + Math.min(...xs)) / 2, cy = (Math.max(...ys) + Math.min(...ys)) / 2;
  const midY = stage.depth / 2;
  return points.map((p) => ({ x: clampTo((p.x - cx) * k, -stage.half + margin, stage.half - margin), y: clampTo(midY + (p.y - cy) * k, margin, stage.depth - margin) }));
}

// ---------- Who goes where ----------
// When a preset is applied, each dancer takes the new spot closest to where they stand now (the assignment with the
// least total walking), so nobody crosses the whole stage for no reason. Hungarian algorithm, fine for 24 dancers.
export function assign(cost) {
  const n = cost.length;
  const u = new Array(n + 1).fill(0), v = new Array(n + 1).fill(0), p = new Array(n + 1).fill(0), way = new Array(n + 1).fill(0);
  for (let i = 1; i <= n; i += 1) {
    p[0] = i;
    let j0 = 0;
    const minv = new Array(n + 1).fill(Infinity), used = new Array(n + 1).fill(false);
    do {
      used[j0] = true;
      const i0 = p[j0];
      let delta = Infinity, j1 = 0;
      for (let j = 1; j <= n; j += 1) {
        if (used[j]) continue;
        const cur = cost[i0 - 1][j - 1] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j += 1) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  const result = new Array(n);
  for (let j = 1; j <= n; j += 1) result[p[j] - 1] = j - 1;
  return result; // result[dancer index] = spot index
}

export function applyPreset(presetId, dancers, current, stage) {
  const preset = PRESETS.find((p) => p.id === presetId);
  const spots = fitToStage(preset.make(dancers.length), stage).map((p) => ({ x: snap(p.x, 0.25), y: snap(p.y, 0.25) }));
  const from = dancers.map((d, i) => current[d.id] || spots[i]);
  const cost = from.map((a) => spots.map((b) => (a.x - b.x) ** 2 + (a.y - b.y) ** 2));
  const pick = assign(cost);
  const pos = {};
  dancers.forEach((d, i) => { pos[d.id] = { ...spots[pick[i]] }; });
  return pos;
}

// A small picture of a preset for its button, drawn from the same points it will place.
export function presetPoints(presetId, n) {
  const preset = PRESETS.find((p) => p.id === presetId);
  return fitToStage(preset.make(n), { half: 4, depth: 5 });
}

// ---------- Time ----------
export const sceneEnd = (s) => s.at + s.hold;
export const sortScenes = (scenes) => [...scenes].sort((a, b) => a.at - b.at);
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2); // ease in-out: people accelerate and settle

// Where every dancer stands at time t: holding a formation, or on the way between two.
export function positionsAt(scenes, dancers, t) {
  const list = sortScenes(scenes);
  if (!list.length) return {};
  const out = {};
  let i = list.findIndex((s) => t < s.at);
  if (i === -1) i = list.length; // after the last formation starts
  const prev = list[i - 1], next = list[i];
  for (const d of dancers) {
    if (!prev) { out[d.id] = next.pos[d.id] || { x: 0, y: 2.5 }; continue; }
    const a = prev.pos[d.id] || { x: 0, y: 2.5 };
    if (!next || t <= sceneEnd(prev)) { out[d.id] = a; continue; }
    const b = next.pos[d.id] || a;
    const k = ease(clampTo((t - sceneEnd(prev)) / Math.max(0.001, next.at - sceneEnd(prev)), 0, 1));
    out[d.id] = { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, moving: k > 0 && k < 1 };
  }
  return out;
}

// Which formation the time is in (holding it), or the one being moved to; null before the first.
export function sceneAt(scenes, t) {
  const list = sortScenes(scenes);
  let found = null;
  for (const s of list) { if (t >= s.at - 0.001) found = s; }
  return found || list[0] || null;
}

// Pairs standing closer than an arm's reach: they'll bump into each other.
export function crowded(pos, min = 0.6) {
  const ids = Object.keys(pos);
  const hits = new Set();
  for (let i = 0; i < ids.length; i += 1) for (let j = i + 1; j < ids.length; j += 1) {
    const a = pos[ids[i]], b = pos[ids[j]];
    if (Math.hypot(a.x - b.x, a.y - b.y) < min - 0.001) { hits.add(ids[i]); hits.add(ids[j]); }
  }
  return hits;
}

// ---------- Counts ----------
// counts: { bpm, start } from the choreo video, or null (then times are plain seconds).
export const beat = (counts) => (counts?.bpm && counts.start !== null && counts.start !== undefined ? 60 / counts.bpm : null);
export function countLabel(t, counts) {
  const b = beat(counts);
  if (!b) return null;
  const n = Math.floor((t - counts.start) / b + 0.02);
  if (n < 0) return null;
  return `${Math.floor(n / 8) + 1}·${(n % 8) + 1}`;
}
export const clock = (t) => {
  const s = Math.max(0, t);
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};
export const clockFine = (t) => `${clock(t)}.${Math.floor((Math.max(0, t) % 1) * 10)}`;
// The step the ± buttons and drags use: half a count with a tempo, half a second without.
export const step = (counts) => (beat(counts) ? beat(counts) / 2 : 0.5);
export const snapTime = (t, counts) => {
  const b = beat(counts);
  if (!b) return Math.max(0, Math.round(t * 10) / 10);
  const start = counts.start;
  return Math.max(0, start + Math.round((t - start) / (b / 2)) * (b / 2));
};

// ---------- New things ----------
export const MAX_SPOTS = 24;
// A new plan: one spot per member (the owner first), at least two, in a line, as the first formation.
export function newPlan(members, count) {
  const stage = { half: 4, depth: 5 };
  const n = Math.max(1, Math.min(MAX_SPOTS, count));
  const spots = Array.from({ length: n }, (_, i) => ({ id: uid(), number: i + 1, color: PALETTE[i % PALETTE.length], member_id: members[i]?.user_id || null, name: '' }));
  const pos = applyPreset('line', spots, {}, stage);
  return { stage, spots, scenes: [{ id: uid(), at: 0, hold: 2, label: '', pos }] };
}

// Changing the stage size keeps everyone where they were in proportion.
export function resizeStage(plan, next) {
  const kx = next.half / plan.stage.half, ky = next.depth / plan.stage.depth;
  const scenes = plan.scenes.map((s) => ({ ...s, pos: Object.fromEntries(Object.entries(s.pos).map(([k, p]) => [k, { x: clampTo(snap(p.x * kx, 0.25), -next.half + 0.25, next.half - 0.25), y: clampTo(snap(p.y * ky, 0.25), 0.25, next.depth - 0.25) }])) }));
  return { ...plan, stage: { ...next }, scenes };
}

// Moves the formation at index i to a new start time, keeping order and at least a short move before and after.
export function moveScene(scenes, id, at) {
  const list = sortScenes(scenes);
  const i = list.findIndex((s) => s.id === id);
  if (i < 0) return scenes;
  const prev = list[i - 1], next = list[i + 1];
  const lo = prev ? sceneEnd(prev) + 0.1 : 0;
  const hi = next ? next.at - list[i].hold - 0.1 : Infinity;
  list[i] = { ...list[i], at: clampTo(at, lo, Math.max(lo, hi)) };
  return list;
}

export function resizeScene(scenes, id, hold) {
  const list = sortScenes(scenes);
  const i = list.findIndex((s) => s.id === id);
  if (i < 0) return scenes;
  const next = list[i + 1];
  const max = next ? next.at - list[i].at - 0.1 : Infinity;
  list[i] = { ...list[i], hold: clampTo(hold, 0.1, Math.max(0.1, max)) };
  return list;
}

// How long the plan runs: its last formation, or the choreo video when that's longer.
export const planLength = (scenes, duration = 0) => {
  const list = sortScenes(scenes);
  const last = list[list.length - 1];
  return Math.max(last ? sceneEnd(last) + 2 : 4, duration || 0);
};

// ---------- For one dancer: where they go next ----------
// The next formation (after t) in which this spot stands somewhere else, or null.
//   { scene, index (1-based), from: {x,y}, to: {x,y}, leaveAt (when the move starts), at (when they must be there) }
export function nextMove(scenes, spotId, t) {
  const list = sortScenes(scenes);
  const here = positionsAt(scenes, [{ id: spotId }], t)[spotId];
  if (!here) return null;
  for (let i = 0; i < list.length; i += 1) {
    const s = list[i];
    if (s.at <= t + 0.001) continue;
    const to = s.pos[spotId];
    if (!to) continue;
    const prev = list[i - 1];
    const from = prev?.pos[spotId] || here;
    if (Math.hypot(to.x - from.x, to.y - from.y) < 0.05) continue;
    return { scene: s, index: i + 1, from, to, leaveAt: prev ? sceneEnd(prev) : 0, at: s.at };
  }
  return null;
}

// A move in a dancer's own words: x grows to their left (stage left), y grows away from the audience.
export function moveWords(from, to) {
  const dx = to.x - from.x, dy = to.y - from.y;
  const amount = (d) => { const v = Math.round(Math.abs(d) * 2) / 2; return `${v} ${v === 1 ? 'step' : 'steps'}`; };
  const parts = [];
  if (Math.abs(dy) >= 0.25) parts.push(`${amount(dy)} ${dy > 0 ? 'back' : 'forward'}`);
  if (Math.abs(dx) >= 0.25) parts.push(`${amount(dx)} to your ${dx > 0 ? 'left' : 'right'}`);
  return parts.length ? parts.join(', ') : 'a little';
}

// How long until t, said in counts when the song has them ("in 3 counts"), else seconds.
export function untilWords(now, t, counts) {
  const gap = t - now;
  if (gap <= 0.05) return 'now';
  const b = beat(counts);
  if (b) { const n = Math.max(1, Math.round(gap / b)); return `in ${n} ${n === 1 ? 'count' : 'counts'}`; }
  const s = Math.max(1, Math.round(gap));
  return `in ${s} s`;
}

// The formation a moment belongs to and its number (1-based), for labels like "Formation 3 · Chorus hit".
export function sceneIndexAt(scenes, t) {
  const list = sortScenes(scenes);
  const s = sceneAt(scenes, t);
  return s ? { scene: s, index: list.findIndex((x) => x.id === s.id) + 1, count: list.length } : null;
}

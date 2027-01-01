// The stage: a grid seen from above, the audience at the bottom. Dancers are numbered dots you can drag, pick with
// a tap, or move with the arrow keys. Drawn in SVG, so it stays sharp at any size and the mini version is the same code.
import { clampTo, snap, dancerLabel } from './model.js';

const U = 60; // px per stage unit in the SVG
const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}, parent) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};

export function createStage(container, { stage, mini = false, editable = false, onMove, onSelect, onMoveEnd } = {}) {
  const { half, depth } = stage;
  const padX = 0.5, top = 0.35, bottom = mini ? 0.5 : 0.95;
  const svg = el('svg', {
    class: `fm-stage${mini ? ' mini' : ''}`,
    viewBox: `${(-half - padX) * U} ${-top * U} ${(half + padX) * 2 * U} ${(depth + top + bottom) * U}`,
    role: editable ? 'application' : 'img',
    'aria-label': editable ? 'Stage. The audience is at the bottom. Drag a dancer, or pick one and use the arrow keys.' : 'Formation on the stage'
  });
  const X = (x) => x * U;
  const Y = (y) => (depth - y) * U;

  // Floor: the stage, its grid every half unit (stronger every unit and at center), the numbers along the front.
  el('rect', { class: 'floor', x: X(-half), y: Y(depth), width: half * 2 * U, height: depth * U, rx: 14 }, svg);
  const grid = el('g', { class: 'grid' }, svg);
  for (let x = -half + 0.5; x < half; x += 0.5) el('line', { x1: X(x), y1: Y(depth), x2: X(x), y2: Y(0), class: x === 0 ? 'center' : Number.isInteger(x) ? 'major' : 'minor' }, grid);
  for (let y = 0.5; y < depth; y += 0.5) el('line', { x1: X(-half), y1: Y(y), x2: X(half), y2: Y(y), class: Number.isInteger(y) ? 'major' : 'minor' }, grid);
  if (!mini) {
    const axis = el('g', { class: 'axis', 'aria-hidden': 'true' }, svg);
    for (let x = -half; x <= half; x += 1) { const t = el('text', { x: X(x), y: Y(0) + 0.32 * U, 'text-anchor': 'middle' }, axis); t.textContent = String(Math.abs(x)); }
    const a = el('text', { x: 0, y: Y(0) + 0.78 * U, 'text-anchor': 'middle', class: 'audience' }, axis);
    a.textContent = 'Audience';
  } else {
    const a = el('text', { x: 0, y: Y(0) + 0.36 * U, 'text-anchor': 'middle', class: 'audience' }, svg);
    a.textContent = 'Audience';
  }
  const trails = el('g', { class: 'trails' }, svg);
  const ghosts = el('g', { class: 'ghosts', 'aria-hidden': 'true' }, svg);
  const layer = el('g', { class: 'dancers' }, svg);
  container.appendChild(svg);

  let dancers = [];
  const nodes = new Map();
  let current = {};
  let selected = null;

  function build(list) {
    dancers = list;
    layer.textContent = '';
    nodes.clear();
    for (const d of list) {
      const g = el('g', { class: 'dancer', 'data-id': d.id }, layer);
      if (editable) { g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button'); }
      el('circle', { class: 'hit', r: 0.42 * U }, g);
      el('circle', { class: 'ring', r: 0.36 * U }, g);
      const dot = el('circle', { class: 'dot', r: 0.27 * U }, g);
      const num = el('text', { class: 'num', 'text-anchor': 'middle', dy: '0.35em' }, g);
      const name = el('text', { class: 'name', 'text-anchor': 'middle', y: 0.52 * U }, g);
      nodes.set(d.id, { g, dot, num, name });
    }
    paintLabels();
  }

  function paintLabels() {
    for (const d of dancers) {
      const n = nodes.get(d.id);
      if (!n) continue;
      const open = !(d.name && d.name.trim());
      n.g.classList.toggle('open', open);
      n.g.style.setProperty('--c', d.color);
      n.num.textContent = String(d.number);
      n.name.textContent = mini ? '' : dancerLabel(d);
    }
  }

  function render(pos, { selectedId = selected, crowd = new Set(), ghost = null, trail = null } = {}) {
    current = pos;
    selected = selectedId;
    for (const d of dancers) {
      const n = nodes.get(d.id);
      const p = pos[d.id];
      if (!n || !p) continue;
      n.g.setAttribute('transform', `translate(${X(p.x)} ${Y(p.y)})`);
      n.g.classList.toggle('selected', d.id === selected);
      n.g.classList.toggle('crowded', crowd.has(d.id));
      if (editable) n.g.setAttribute('aria-label', `${dancerLabel(d)}, number ${d.number}: ${Math.abs(p.x)} ${p.x < 0 ? 'left' : p.x > 0 ? 'right' : ''} of center, ${p.y} from the front${crowd.has(d.id) ? '. Too close to someone' : ''}`);
    }
    // Where everyone stood in the formation before: faint dots, with a line to where they stand now.
    ghosts.textContent = '';
    trails.textContent = '';
    if (ghost) {
      for (const d of dancers) {
        const a = ghost[d.id], b = pos[d.id];
        if (!a || !b) continue;
        el('circle', { cx: X(a.x), cy: Y(a.y), r: 0.2 * U, style: `--c:${d.color}` }, ghosts);
        if (Math.hypot(a.x - b.x, a.y - b.y) > 0.01) el('line', { x1: X(a.x), y1: Y(a.y), x2: X(b.x), y2: Y(b.y), style: `--c:${d.color}` }, trails);
      }
    }
    if (trail) {
      for (const d of dancers) {
        const pts = trail[d.id];
        if (!pts || pts.length < 2) continue;
        el('polyline', { points: pts.map((p) => `${X(p.x)},${Y(p.y)}`).join(' '), style: `--c:${d.color}` }, trails);
      }
    }
  }

  // ---------- Editing ----------
  if (editable) {
    let drag = null;
    const toStage = (ev) => {
      const pt = svg.createSVGPoint();
      pt.x = ev.clientX; pt.y = ev.clientY;
      const p = pt.matrixTransform(svg.getScreenCTM().inverse());
      return { x: clampTo(snap(p.x / U, 0.25), -half + 0.25, half - 0.25), y: clampTo(snap(depth - p.y / U, 0.25), 0.25, depth - 0.25) };
    };
    svg.addEventListener('pointerdown', (ev) => {
      const g = ev.target.closest('.dancer');
      if (!g) { onSelect?.(null); return; }
      const id = g.dataset.id;
      onSelect?.(id);
      const start = current[id];
      const p0 = toStage(ev);
      drag = { id, dx: start.x - p0.x, dy: start.y - p0.y, moved: false, pointer: ev.pointerId };
      svg.setPointerCapture(ev.pointerId);
      g.classList.add('dragging');
      ev.preventDefault();
    });
    svg.addEventListener('pointermove', (ev) => {
      if (!drag || ev.pointerId !== drag.pointer) return;
      const p = toStage(ev);
      const x = clampTo(snap(p.x + drag.dx, 0.25), -half + 0.25, half - 0.25);
      const y = clampTo(snap(p.y + drag.dy, 0.25), 0.25, depth - 0.25);
      const was = current[drag.id];
      if (was && was.x === x && was.y === y) return;
      drag.moved = true;
      onMove?.(drag.id, { x, y });
    });
    const end = (ev) => {
      if (!drag || ev.pointerId !== drag.pointer) return;
      nodes.get(drag.id)?.g.classList.remove('dragging');
      if (drag.moved) onMoveEnd?.(drag.id);
      drag = null;
    };
    svg.addEventListener('pointerup', end);
    svg.addEventListener('pointercancel', end);
    svg.addEventListener('keydown', (ev) => {
      const g = ev.target.closest('.dancer');
      if (!g) return;
      const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
      if (dirs[ev.key]) {
        ev.preventDefault();
        const k = ev.shiftKey ? 0.25 : 0.5;
        const p = current[g.dataset.id];
        onSelect?.(g.dataset.id);
        onMove?.(g.dataset.id, { x: clampTo(p.x + dirs[ev.key][0] * k, -half + 0.25, half - 0.25), y: clampTo(p.y + dirs[ev.key][1] * k, 0.25, depth - 0.25) });
        onMoveEnd?.(g.dataset.id);
      } else if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onSelect?.(g.dataset.id); }
      else if (ev.key === 'Escape') onSelect?.(null);
    });
  }

  return { svg, build, render, paintLabels, get selected() { return selected; } };
}

// A formation as a tiny picture (timeline cards, preset buttons): colored dots only.
// With a stage, dots sit where they stand on it; without, the shape fills the picture.
export function thumb(points, colors, { w = 56, h = 28, r = 2.4, stage = null } = {}) {
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const minX = stage ? -stage.half : Math.min(...xs, -1), maxX = stage ? stage.half : Math.max(...xs, 1);
  const minY = stage ? 0 : Math.min(...ys, 1), maxY = stage ? stage.depth : Math.max(...ys, 3);
  const sx = (w - r * 4) / Math.max(1, maxX - minX), sy = (h - r * 4) / Math.max(1, maxY - minY);
  const k = Math.min(sx, sy);
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const dots = points.map((p, i) => `<circle cx="${(w / 2 + (p.x - cx) * k).toFixed(1)}" cy="${(h / 2 - (p.y - cy) * k).toFixed(1)}" r="${r}" fill="${colors[i % colors.length]}"/>`).join('');
  return `<svg class="fm-thumb" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${dots}</svg>`;
}

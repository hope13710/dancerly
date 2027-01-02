// The stage, seen from above: numbered dots you drag, pick, or move with the arrow keys. SVG, so it stays sharp at any
// size and the small version (Practice, review) is the same code.
// Two ways to look at it:
//   audience: the audience at the bottom, as the person setting formations sees it from the front;
//   dancer:   turned around, the audience at the top and left and right as the dancers on stage have them;
//   mirror:   the audience at the bottom, left and right swapped: like the studio mirror, and like Practice's mirrored
//             video (the small stage in Practice follows its Mirror button).
import { clampTo, snap, spotLabel } from './formation-model.js';

const U = 60; // SVG units per stage unit
const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}, parent) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};

// mini: the small stage next to a video. labels: 'all' names every dot (mini shows only "You" otherwise).
// onTap(id): a dot was tapped on a stage you can't edit (the review screen uses it to @mention).
export function createStage(container, { mini = false, editable = false, labels = null, onMove, onMoveEnd, onSelect, onTap } = {}) {
  const svg = el('svg', { class: `fm-stage${mini ? ' fm-small' : ''}` });
  container.appendChild(svg);
  let stage = { half: 4, depth: 5 };
  let view = 'audience';
  let spots = [];
  let names = {};
  let me = null;
  let current = {};
  let selected = null;
  const nodes = new Map();
  let floorLayer, ghosts, trails, nextLayer, layer;

  const flip = () => view === 'dancer'; // front at the top
  const flipX = () => view !== 'audience'; // dancer's left on the left
  const X = (x) => (flipX() ? -x : x) * U;
  const Y = (y) => (flip() ? y : stage.depth - y) * U;

  // Floor: the stage, its grid every half unit (stronger every unit and at center), numbers and the audience side.
  function drawFloor() {
    svg.textContent = '';
    const { half, depth } = stage;
    const pad = 0.5, near = mini ? 0.55 : 0.95, far = 0.3;
    const top = flip() ? near : far, bottom = flip() ? far : near;
    svg.setAttribute('viewBox', `${(-half - pad) * U} ${-top * U} ${(half + pad) * 2 * U} ${(depth + top + bottom) * U}`);
    svg.setAttribute('role', editable ? 'application' : onTap ? 'group' : 'img');
    svg.setAttribute('aria-label', `Stage, ${view === 'dancer' ? 'as the dancers see it: the audience is at the top' : view === 'mirror' ? 'as in the mirror: the audience is at the bottom, left and right swapped' : 'from the audience: the audience is at the bottom'}.${editable ? ' Drag a dancer, or pick one and use the arrow keys.' : onTap ? ' Tap a dancer to mention them.' : ''}`);
    floorLayer = el('g', { class: 'fm-floor-g' }, svg);
    el('rect', { class: 'fm-floor', x: -half * U, y: 0, width: half * 2 * U, height: depth * U, rx: 14 }, floorLayer);
    const grid = el('g', { class: 'fm-grid' }, floorLayer);
    for (let x = -half + 0.5; x < half; x += 0.5) el('line', { x1: x * U, y1: 0, x2: x * U, y2: depth * U, class: x === 0 ? 'center' : Number.isInteger(x) ? 'major' : 'minor' }, grid);
    for (let y = 0.5; y < depth; y += 0.5) el('line', { x1: -half * U, y1: y * U, x2: half * U, y2: y * U, class: Number.isInteger(y) ? 'major' : 'minor' }, grid);
    const frontY = Y(0);
    const out = flip() ? -1 : 1; // which way is away from the stage, toward the audience
    if (!mini) {
      const axis = el('g', { class: 'fm-axis', 'aria-hidden': 'true' }, floorLayer);
      for (let x = -half; x <= half; x += 1) { const t = el('text', { x: x * U, y: frontY + out * 0.32 * U, 'text-anchor': 'middle', 'dominant-baseline': 'middle' }, axis); t.textContent = String(Math.abs(x)); }
    }
    const a = el('text', { x: 0, y: frontY + out * (mini ? 0.34 : 0.75) * U, 'text-anchor': 'middle', 'dominant-baseline': 'middle', class: 'fm-audience' }, floorLayer);
    a.textContent = view === 'mirror' ? 'Mirror' : 'Audience';
    trails = el('g', { class: 'fm-trails', 'aria-hidden': 'true' }, svg);
    nextLayer = el('g', { class: 'fm-next', 'aria-hidden': 'true' }, svg);
    ghosts = el('g', { class: 'fm-ghosts', 'aria-hidden': 'true' }, svg);
    layer = el('g', { class: 'fm-dots' }, svg);
    buildDots();
  }

  function buildDots() {
    if (!layer) return;
    layer.textContent = '';
    nodes.clear();
    for (const s of spots) {
      const g = el('g', { class: 'fm-dot', 'data-id': s.id }, layer);
      if (editable || onTap) { g.setAttribute('tabindex', '0'); g.setAttribute('role', 'button'); }
      el('circle', { class: 'hit', r: 0.42 * U }, g);
      el('circle', { class: 'ring', r: 0.36 * U }, g);
      el('circle', { class: 'dot', r: 0.27 * U }, g);
      const num = el('text', { class: 'num', 'text-anchor': 'middle', dy: '0.35em' }, g);
      const name = el('text', { class: 'name', 'text-anchor': 'middle', y: 0.53 * U }, g);
      nodes.set(s.id, { g, num, name });
    }
    paintLabels();
  }

  function paintLabels() {
    for (const s of spots) {
      const n = nodes.get(s.id);
      if (!n) continue;
      n.g.classList.toggle('open', !s.member_id && !(s.name && s.name.trim()));
      n.g.classList.toggle('me', Boolean(me && s.member_id === me));
      n.g.style.setProperty('--c', s.color);
      n.num.textContent = String(s.number);
      const mine = me && s.member_id === me;
      const label = spotLabel(s, names);
      n.name.textContent = mini && labels !== 'all' ? (mine ? 'You' : '') : mini ? (mine ? 'You' : label.split(' ')[0]) : (mine ? `${label} (you)` : label);
      if (onTap) n.g.setAttribute('aria-label', `Mention ${label}`);
    }
  }

  // next: { from, to } for the dancer marked as you: a dashed arrow to where you go next.
  function render(pos, { selectedId = selected, crowd = new Set(), ghost = null, next = null } = {}) {
    current = pos;
    selected = selectedId;
    for (const s of spots) {
      const n = nodes.get(s.id);
      const p = pos[s.id];
      if (!n || !p) continue;
      n.g.setAttribute('transform', `translate(${X(p.x)} ${Y(p.y)})`);
      n.g.classList.toggle('selected', s.id === selected);
      n.g.classList.toggle('crowded', crowd.has(s.id));
      if (editable) {
        const side = p.x < 0 ? 'stage right' : p.x > 0 ? 'stage left' : 'center';
        n.g.setAttribute('aria-label', `${spotLabel(s, names)}, number ${s.number}: ${p.x ? `${Math.abs(p.x)} to ${side}` : 'center'}, ${p.y} from the front${crowd.has(s.id) ? '. Too close to someone' : ''}`);
      }
    }
    // Where everyone stood in the formation before: faint dots, with a line to where they stand now.
    ghosts.textContent = '';
    trails.textContent = '';
    if (ghost) {
      for (const s of spots) {
        const a = ghost[s.id], b = pos[s.id];
        if (!a || !b) continue;
        el('circle', { cx: X(a.x), cy: Y(a.y), r: 0.2 * U, style: `--c:${s.color}` }, ghosts);
        if (Math.hypot(a.x - b.x, a.y - b.y) > 0.01) el('line', { x1: X(a.x), y1: Y(a.y), x2: X(b.x), y2: Y(b.y), style: `--c:${s.color}` }, trails);
      }
    }
    nextLayer.textContent = '';
    const mine = me && spots.find((s) => s.member_id === me);
    const at = mine && pos[mine.id];
    if (next && at) {
      const x1 = X(at.x), y1 = Y(at.y), x2 = X(next.to.x), y2 = Y(next.to.y);
      const len = Math.hypot(x2 - x1, y2 - y1);
      if (len > 0.45 * U) {
        // Start outside your dot, stop short of the target ring.
        const ux = (x2 - x1) / len, uy = (y2 - y1) / len;
        const sx = x1 + ux * 0.4 * U, sy = y1 + uy * 0.4 * U, ex = x2 - ux * 0.3 * U, ey = y2 - uy * 0.3 * U;
        el('circle', { class: 'fm-next-spot', cx: x2, cy: y2, r: 0.27 * U, style: `--c:${mine.color}` }, nextLayer);
        el('line', { class: 'fm-next-line', x1: sx, y1: sy, x2: ex, y2: ey, style: `--c:${mine.color}` }, nextLayer);
        const h = 0.16 * U, px = -uy, py = ux;
        el('path', { class: 'fm-next-head', d: `M${ex} ${ey} L${ex - ux * h + px * h * 0.7} ${ey - uy * h + py * h * 0.7} L${ex - ux * h - px * h * 0.7} ${ey - uy * h - py * h * 0.7} Z`, style: `--c:${mine.color}` }, nextLayer);
      }
    }
  }
  if (onTap && !editable) {
    svg.addEventListener('click', (ev) => { const g = ev.target.closest('.fm-dot'); if (g) onTap(g.dataset.id); });
    svg.addEventListener('keydown', (ev) => { const g = ev.target.closest('.fm-dot'); if (g && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); onTap(g.dataset.id); } });
  }

  // ---------- Editing ----------
  if (editable) {
    let drag = null;
    const toStage = (ev) => {
      const pt = svg.createSVGPoint();
      pt.x = ev.clientX; pt.y = ev.clientY;
      const p = pt.matrixTransform(svg.getScreenCTM().inverse());
      const x = (flipX() ? -1 : 1) * (p.x / U);
      const y = flip() ? p.y / U : stage.depth - p.y / U;
      return { x, y };
    };
    const inside = ({ x, y }) => ({ x: clampTo(snap(x, 0.25), -stage.half + 0.25, stage.half - 0.25), y: clampTo(snap(y, 0.25), 0.25, stage.depth - 0.25) });
    svg.addEventListener('pointerdown', (ev) => {
      const g = ev.target.closest('.fm-dot');
      if (!g) { onSelect?.(null); return; }
      const id = g.dataset.id;
      onSelect?.(id);
      const start = current[id];
      if (!start) return;
      const p0 = toStage(ev);
      drag = { id, dx: start.x - p0.x, dy: start.y - p0.y, moved: false, pointer: ev.pointerId };
      svg.setPointerCapture(ev.pointerId);
      g.classList.add('dragging');
      ev.preventDefault();
    });
    svg.addEventListener('pointermove', (ev) => {
      if (!drag || ev.pointerId !== drag.pointer) return;
      const p = toStage(ev);
      const next = inside({ x: p.x + drag.dx, y: p.y + drag.dy });
      const was = current[drag.id];
      if (was && was.x === next.x && was.y === next.y) return;
      drag.moved = true;
      onMove?.(drag.id, next);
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
      const g = ev.target.closest('.fm-dot');
      if (!g) return;
      // Arrow keys move the dot the way it looks on screen, whichever way the stage is turned.
      const dirs = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, 1], ArrowDown: [0, -1] };
      if (dirs[ev.key]) {
        ev.preventDefault();
        const k = ev.shiftKey ? 0.25 : 0.5;
        const fx = flipX() ? -1 : 1, fy = flip() ? -1 : 1;
        const p = current[g.dataset.id];
        onSelect?.(g.dataset.id);
        onMove?.(g.dataset.id, inside({ x: p.x + dirs[ev.key][0] * k * fx, y: p.y + dirs[ev.key][1] * k * fy }));
        onMoveEnd?.(g.dataset.id);
      } else if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); onSelect?.(g.dataset.id); }
      else if (ev.key === 'Escape') onSelect?.(null);
    });
  }

  return {
    svg,
    // Everything the picture depends on apart from positions; cheap enough to call on any change.
    set({ stage: st = stage, spots: sp = spots, names: nm = names, me: m = me, view: v = view } = {}) {
      const redraw = st.half !== stage.half || st.depth !== stage.depth || v !== view || !layer;
      const rebuild = sp.length !== spots.length || sp.some((s, i) => s.id !== spots[i]?.id);
      stage = st; spots = sp; names = nm; me = m; view = v;
      if (redraw) drawFloor(); else if (rebuild) buildDots(); else paintLabels();
    },
    render,
    get view() { return view; },
    get selected() { return selected; }
  };
}

// A formation as a tiny picture (timeline cards, shape buttons): colored dots only, as the audience sees it.
export function thumb(points, colors, { w = 56, h = 28, r = 2.4, stage = null, floor = false } = {}) {
  const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
  const minX = stage ? -stage.half : Math.min(...xs, -1), maxX = stage ? stage.half : Math.max(...xs, 1);
  const minY = stage ? 0 : Math.min(...ys, 1), maxY = stage ? stage.depth : Math.max(...ys, 3);
  const k = Math.min((w - r * 4) / Math.max(1, maxX - minX), (h - r * 4) / Math.max(1, maxY - minY));
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  // On the stage picture a dot is at most ~0.4 of a step across, so dancers a step apart never run together.
  const rd = floor ? Math.min(r, k * 0.36) : r;
  const dots = points.map((p, i) => `<circle cx="${(w / 2 + (p.x - cx) * k).toFixed(1)}" cy="${(h / 2 - (p.y - cy) * k).toFixed(1)}" r="${rd.toFixed(1)}" fill="${colors[i % colors.length]}"/>`).join('');
  // floor: the stage itself under the dots, as on the Formations page (a faint grid, the center line, the audience edge).
  let under = '';
  if (floor && stage) {
    const X = (x) => (w / 2 + (x - cx) * k).toFixed(1), Y = (y) => (h / 2 - (y - cy) * k).toFixed(1);
    const lines = [];
    for (let x = -stage.half + 1; x < stage.half; x += 1) if (x) lines.push(`<line x1="${X(x)}" y1="${Y(stage.depth)}" x2="${X(x)}" y2="${Y(0)}"/>`);
    for (let y = 1; y < stage.depth; y += 1) lines.push(`<line x1="${X(-stage.half)}" y1="${Y(y)}" x2="${X(stage.half)}" y2="${Y(y)}"/>`);
    under = `<rect x="${X(-stage.half)}" y="${Y(stage.depth)}" width="${(2 * stage.half * k).toFixed(1)}" height="${(stage.depth * k).toFixed(1)}" rx="${r}" fill="rgba(255,255,255,0.04)" stroke="rgba(255,255,255,0.14)"/>`
      + `<g stroke="rgba(255,255,255,0.07)" stroke-width="0.8">${lines.join('')}</g>`
      + `<line x1="${X(0)}" y1="${Y(stage.depth)}" x2="${X(0)}" y2="${Y(0)}" stroke="rgba(255,255,255,0.22)" stroke-dasharray="2 2"/>`
      + `<line x1="${X(-stage.half)}" y1="${(+Y(0) + r * 0.9).toFixed(1)}" x2="${X(stage.half)}" y2="${(+Y(0) + r * 0.9).toFixed(1)}" stroke="rgba(255,255,255,0.35)" stroke-width="1.6" stroke-linecap="round"/>`;
  }
  return `<svg class="fm-thumb" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" aria-hidden="true">${under}${dots}</svg>`;
}

// The timeline: formations as cards in time, the moves between them as strands that cross where dancers swap sides.
// The playhead stays in the middle and the strip slides under it (video-editor style): swiping scrubs, and playing
// scrolls it. Horizontal on phones, vertical beside the stage on wide screens: one component, two axes.
import { sortScenes, sceneEnd, beat, snapTime } from './model.js';
import { thumb } from './stage.js';

const PPS = 44; // px per second

export function createTimeline(container, { vertical = false, onScrub, onPick, onResize, onResizeEnd } = {}) {
  container.classList.add('fm-tl', vertical ? 'v' : 'h');
  container.innerHTML = '<div class="fm-tl-scroll" tabindex="0" aria-label="Timeline. Swipe to move through the piece."><div class="fm-tl-track"><div class="fm-tl-ticks"></div><canvas class="fm-tl-wave" aria-hidden="true"></canvas><div class="fm-tl-items"></div></div></div><div class="fm-tl-head" aria-hidden="true"></div>';
  const scroller = container.querySelector('.fm-tl-scroll');
  const track = container.querySelector('.fm-tl-track');
  const ticks = container.querySelector('.fm-tl-ticks');
  const items = container.querySelector('.fm-tl-items');
  const wave = container.querySelector('.fm-tl-wave');
  let piece = null, selectedId = null, length = 10, pad = 0, ignoreScroll = 0, peaks = null;

  const size = () => (vertical ? scroller.clientHeight : scroller.clientWidth);
  const pos = (t) => pad + t * PPS;
  const place = (node, start, len) => {
    if (vertical) { node.style.top = `${start}px`; node.style.height = `${len}px`; } else { node.style.left = `${start}px`; node.style.width = `${len}px`; }
  };

  function layout(p, length_, sel) {
    piece = p; length = length_; selectedId = sel;
    pad = Math.round(size() / 2);
    const total = pad * 2 + length * PPS;
    if (vertical) track.style.height = `${total}px`; else track.style.width = `${total}px`;
    drawTicks();
    drawWave();
    drawItems();
  }

  function drawTicks() {
    ticks.textContent = '';
    const b = beat(piece.music);
    const start = piece.music?.countStart ?? 0;
    const frag = document.createDocumentFragment();
    if (b && piece.music?.countStart !== null && piece.music?.countStart !== undefined) {
      // A tick on every count, a number on every eight.
      for (let n = 0, t = start; t <= length; n += 1, t = start + n * b) {
        const k = document.createElement('i');
        k.className = n % 8 === 0 ? 'eight' : 'count';
        if (n % 8 === 0) k.dataset.label = String(n / 8 + 1);
        k.style[vertical ? 'top' : 'left'] = `${pos(t)}px`;
        frag.appendChild(k);
      }
    } else {
      for (let t = 0; t <= length; t += 1) {
        const k = document.createElement('i');
        k.className = t % 5 === 0 ? 'eight' : 'count';
        if (t % 5 === 0) k.dataset.label = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
        k.style[vertical ? 'top' : 'left'] = `${pos(t)}px`;
        frag.appendChild(k);
      }
    }
    ticks.appendChild(frag);
  }

  // The music's loudness behind the cards, so you can see the beat drops you're placing formations on.
  function drawWave() {
    const dpr = window.devicePixelRatio || 1;
    const along = length * PPS, across = vertical ? container.clientWidth : container.clientHeight;
    wave.style[vertical ? 'top' : 'left'] = `${pad}px`;
    if (!peaks || !along || !across) { wave.width = 0; wave.height = 0; return; }
    const w = vertical ? across : along, h = vertical ? along : across;
    wave.width = Math.min(32000, Math.round(w * dpr)); wave.height = Math.min(32000, Math.round(h * dpr));
    wave.style.width = `${w}px`; wave.style.height = `${h}px`;
    const g = wave.getContext('2d');
    g.scale(dpr, dpr);
    g.fillStyle = 'rgba(165, 166, 255, 0.16)';
    const perSec = peaks.rate;
    for (let i = 0; i < peaks.data.length; i += 1) {
      const t = i / perSec;
      if (t > length) break;
      const a = t * PPS, m = peaks.data[i] * across * 0.42;
      if (vertical) g.fillRect(across / 2 - m, a, m * 2, Math.max(1, PPS / perSec)); else g.fillRect(a, across / 2 - m, Math.max(1, PPS / perSec), m * 2);
    }
  }

  function drawItems() {
    items.textContent = '';
    const list = sortScenes(piece.scenes);
    const colors = piece.dancers.map((d) => d.color);
    list.forEach((s, i) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `fm-card${s.id === selectedId ? ' on' : ''}`;
      card.dataset.id = s.id;
      const pts = piece.dancers.map((d) => s.pos[d.id] || { x: 0, y: 2.5 });
      card.setAttribute('aria-label', `Formation ${i + 1}${s.label ? `, ${s.label}` : ''}`);
      card.setAttribute('aria-pressed', String(s.id === selectedId));
      card.innerHTML = `<span class="fm-card-n">${i + 1}${s.label ? `<em>${escapeHtml(s.label)}</em>` : ''}</span>${thumb(pts, colors, { w: 52, h: 32, r: 2.8, stage: piece.stage })}${s.id === selectedId ? '<span class="fm-card-grip" data-grip aria-label="Drag to change how long this formation holds" role="slider"></span>' : ''}`;
      place(card, pos(s.at), Math.max(18, s.hold * PPS));
      items.appendChild(card);
      const next = list[i + 1];
      if (next) {
        const gap = document.createElement('div');
        gap.className = 'fm-move';
        place(gap, pos(sceneEnd(s)), Math.max(0, (next.at - sceneEnd(s)) * PPS));
        gap.innerHTML = strands(piece, s, next, vertical);
        items.appendChild(gap);
      }
    });
  }

  // ---------- Scrolling is scrubbing ----------
  function setTime(t) {
    const target = Math.round(t * PPS);
    const now = vertical ? scroller.scrollTop : scroller.scrollLeft;
    if (Math.abs(now - target) < 1) return;
    ignoreScroll += 1;
    if (vertical) scroller.scrollTop = target; else scroller.scrollLeft = target;
  }
  scroller.addEventListener('scroll', () => {
    if (ignoreScroll > 0) { ignoreScroll -= 1; return; }
    const v = vertical ? scroller.scrollTop : scroller.scrollLeft;
    onScrub?.(Math.max(0, v / PPS));
  }, { passive: true });

  // ---------- Picking and resizing ----------
  let resize = null;
  items.addEventListener('pointerdown', (ev) => {
    const grip = ev.target.closest('[data-grip]');
    if (!grip) return;
    const card = grip.closest('.fm-card');
    const s = piece.scenes.find((x) => x.id === card.dataset.id);
    resize = { id: s.id, start: vertical ? ev.clientY : ev.clientX, hold: s.hold, pointer: ev.pointerId };
    grip.setPointerCapture(ev.pointerId);
    ev.preventDefault();
    ev.stopPropagation();
  });
  items.addEventListener('pointermove', (ev) => {
    if (!resize || ev.pointerId !== resize.pointer) return;
    const d = ((vertical ? ev.clientY : ev.clientX) - resize.start) / PPS;
    const s = piece.scenes.find((x) => x.id === resize.id);
    const end = snapTime(s.at + Math.max(0.1, resize.hold + d), piece.music);
    onResize?.(resize.id, Math.max(0.1, end - s.at));
  });
  const endResize = (ev) => { if (resize && ev.pointerId === resize.pointer) { resize = null; onResizeEnd?.(); } };
  items.addEventListener('pointerup', endResize);
  items.addEventListener('pointercancel', endResize);
  items.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-grip]')) return;
    const card = ev.target.closest('.fm-card');
    if (card) onPick?.(card.dataset.id);
  });
  scroller.addEventListener('keydown', (ev) => {
    const keys = vertical ? { ArrowUp: -1, ArrowDown: 1 } : { ArrowLeft: -1, ArrowRight: 1 };
    if (keys[ev.key] === undefined) return;
    ev.preventDefault();
    const v = vertical ? scroller.scrollTop : scroller.scrollLeft;
    onScrub?.(Math.max(0, v / PPS + keys[ev.key] * (ev.shiftKey ? 2 : 0.5)));
  });

  return {
    layout,
    setTime,
    setPeaks(p) { peaks = p; if (piece) drawWave(); },
    refresh(p, sel) { piece = p; selectedId = sel; drawItems(); },
    get vertical() { return vertical; }
  };
}

// One strand per dancer from their place in the line-up (left to right) before the move to their place after it.
function strands(piece, a, b, vertical) {
  const rank = (s) => {
    const order = [...piece.dancers].sort((x, y) => (s.pos[x.id]?.x ?? 0) - (s.pos[y.id]?.x ?? 0) || (s.pos[x.id]?.y ?? 0) - (s.pos[y.id]?.y ?? 0));
    return new Map(order.map((d, i) => [d.id, i]));
  };
  const ra = rank(a), rb = rank(b);
  const n = piece.dancers.length;
  const lane = (i) => (10 + (i / Math.max(1, n - 1)) * 80).toFixed(1);
  const paths = piece.dancers.map((d) => {
    const y1 = lane(ra.get(d.id)), y2 = lane(rb.get(d.id));
    const p = vertical ? `M${y1} 0 C${y1} 50 ${y2} 50 ${y2} 100` : `M0 ${y1} C50 ${y1} 50 ${y2} 100 ${y2}`;
    return `<path d="${p}" stroke="${d.color}"/>`;
  }).join('');
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${paths}</svg>`;
}

const escapeHtml = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Loudness peaks of a media file, a few per second, for the timeline and the line-up screen.
export async function peaksOf(url, { rate = 20, seconds = 600 } = {}) {
  const buf = await (await fetch(url)).arrayBuffer();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  let audio;
  try { audio = await ctx.decodeAudioData(buf); } finally { ctx.close?.(); }
  const ch = audio.getChannelData(0);
  const hop = Math.floor(audio.sampleRate / rate);
  const frames = Math.min(Math.floor(ch.length / hop), seconds * rate);
  const data = new Float32Array(frames);
  let max = 0;
  for (let f = 0; f < frames; f += 1) {
    let m = 0;
    for (let i = f * hop, end = i + hop; i < end; i += 8) m = Math.max(m, Math.abs(ch[i]));
    data[f] = m;
    max = Math.max(max, m);
  }
  if (max) for (let f = 0; f < frames; f += 1) data[f] /= max;
  return { rate, data };
}

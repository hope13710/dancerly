// The formations timeline: formations as cards in time, the moves between them as strands that cross where dancers
// swap sides, and the choreo video's sections (from Practice) as bands behind them. The playhead stays in the middle
// and the strip slides under it: swiping scrubs, playing scrolls it. Horizontal on phones, vertical beside the stage
// on wide screens: one component, two axes.
//   doc: { stage, spots, scenes, counts, sections: [{ name, start, end }] }
import { sortScenes, sceneEnd, beat, snapTime } from './formation-model.js';
import { thumb } from './formation-stage.js';
import { esc } from './esc.js';

const PPS = 44; // px per second

export function createTimeline(container, { vertical = false, editable = false, wheel = true, onScrub, onPick, onResize, onResizeEnd } = {}) {
  container.classList.add('fm-tl', vertical ? 'v' : 'h');
  container.innerHTML = '<div class="fm-tl-scroll" tabindex="0" aria-label="Formations timeline. Swipe, drag, click a moment or use the arrow keys to move through the dance."><div class="fm-tl-track"><div class="fm-tl-bands" aria-hidden="true"></div><div class="fm-tl-ticks" aria-hidden="true"></div><div class="fm-tl-items"></div></div></div><div class="fm-tl-head" aria-hidden="true"></div>';
  const scroller = container.querySelector('.fm-tl-scroll');
  const track = container.querySelector('.fm-tl-track');
  const bands = container.querySelector('.fm-tl-bands');
  const ticks = container.querySelector('.fm-tl-ticks');
  const items = container.querySelector('.fm-tl-items');
  let doc = null, selectedId = null, length = 10, pad = 0, ignoreScroll = 0;

  const size = () => (vertical ? scroller.clientHeight : scroller.clientWidth);
  const pos = (t) => pad + t * PPS;
  const place = (node, start, len) => {
    if (vertical) { node.style.top = `${start}px`; node.style.height = `${len}px`; } else { node.style.left = `${start}px`; node.style.width = `${len}px`; }
  };

  function layout(d, len, sel) {
    doc = d; length = len; selectedId = sel;
    pad = Math.round(size() / 2);
    const total = pad * 2 + length * PPS;
    if (vertical) { track.style.height = `${total}px`; track.style.width = ''; } else { track.style.width = `${total}px`; track.style.height = ''; }
    drawTicks();
    drawBands();
    drawItems();
  }

  // A tick on every count and a number on every eight, with a tempo; a tick a second and a time every five without.
  function drawTicks() {
    ticks.textContent = '';
    const b = beat(doc.counts);
    const frag = document.createDocumentFragment();
    const add = (t, major, label) => {
      const k = document.createElement('i');
      k.className = major ? 'major' : '';
      if (label) k.dataset.label = label;
      k.style[vertical ? 'top' : 'left'] = `${pos(t)}px`;
      frag.appendChild(k);
    };
    if (b) {
      for (let n = 0; doc.counts.start + n * b <= length && n < 4000; n += 1) add(doc.counts.start + n * b, n % 8 === 0, n % 8 === 0 ? String(n / 8 + 1) : '');
    } else {
      for (let t = 0; t <= length; t += 1) add(t, t % 5 === 0, t % 5 === 0 ? `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}` : '');
    }
    ticks.appendChild(frag);
  }

  function drawBands() {
    bands.textContent = '';
    for (const s of doc.sections || []) {
      const end = Math.min(s.end ?? length, length);
      if (!(end > s.start)) continue;
      const b = document.createElement('span');
      b.textContent = s.name;
      place(b, pos(s.start), (end - s.start) * PPS);
      bands.appendChild(b);
    }
  }

  function drawItems() {
    items.textContent = '';
    const list = sortScenes(doc.scenes);
    const colors = doc.spots.map((d) => d.color);
    list.forEach((s, i) => {
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `fm-card${s.id === selectedId ? ' on' : ''}`;
      card.dataset.id = s.id;
      const pts = doc.spots.map((d) => s.pos[d.id] || { x: 0, y: doc.stage.depth / 2 });
      card.setAttribute('aria-label', `Formation ${i + 1}${s.label ? `, ${s.label}` : ''}`);
      card.setAttribute('aria-pressed', String(s.id === selectedId));
      const grip = editable && s.id === selectedId ? '<span class="fm-card-grip" data-grip title="Drag to change how long this formation holds"></span>' : '';
      card.innerHTML = `<span class="fm-card-n">${i + 1}${s.label ? `<em>${esc(s.label)}</em>` : ''}</span>${s.note ? '<i class="fm-card-note" title="Has notes for the team" aria-label="Has notes"></i>' : ''}${thumb(pts, colors, { w: 52, h: 32, r: 2.8, stage: doc.stage })}${grip}`;
      place(card, pos(s.at), Math.max(18, s.hold * PPS));
      items.appendChild(card);
      const next = list[i + 1];
      if (next) {
        const gap = document.createElement('div');
        gap.className = 'fm-move';
        place(gap, pos(sceneEnd(s)), Math.max(0, (next.at - sceneEnd(s)) * PPS));
        gap.innerHTML = strands(doc.spots, s, next, vertical);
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
    const s = doc.scenes.find((x) => x.id === grip.closest('.fm-card').dataset.id);
    resize = { id: s.id, start: vertical ? ev.clientY : ev.clientX, hold: s.hold, pointer: ev.pointerId };
    grip.setPointerCapture(ev.pointerId);
    ev.preventDefault();
    ev.stopPropagation();
  });
  items.addEventListener('pointermove', (ev) => {
    if (!resize || ev.pointerId !== resize.pointer) return;
    const d = ((vertical ? ev.clientY : ev.clientX) - resize.start) / PPS;
    const s = doc.scenes.find((x) => x.id === resize.id);
    const end = snapTime(s.at + Math.max(0.1, resize.hold + d), doc.counts);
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

  // ---------- Mouse: click to jump, drag to scrub, wheel to move ----------
  // The time under the pointer: the strip slides under a playhead in the middle, so it's the scroll position plus how
  // far the pointer is along the visible strip, less the half-width of padding before 0:00.
  const timeAt = (ev) => {
    const r = scroller.getBoundingClientRect();
    const along = vertical ? ev.clientY - r.top + scroller.scrollTop : ev.clientX - r.left + scroller.scrollLeft;
    return Math.max(0, Math.min(length, (along - pad) / PPS));
  };
  // A click on the strip, not on a formation, moves the playhead there. A press that moves more than 5px is a drag
  // instead: the strip follows the mouse, as a finger swipe does, and the click that ends it picks nothing.
  let grab = null;
  scroller.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType !== 'mouse' || ev.button !== 0 || ev.target.closest('[data-grip]')) return;
    grab = { x: ev.clientX, y: ev.clientY, scroll: vertical ? scroller.scrollTop : scroller.scrollLeft, id: ev.pointerId, moved: false };
  });
  scroller.addEventListener('pointermove', (ev) => {
    if (!grab || ev.pointerId !== grab.id) return;
    const d = vertical ? ev.clientY - grab.y : ev.clientX - grab.x;
    if (!grab.moved) {
      if (Math.abs(d) < 5) return;
      grab.moved = true;
      scroller.setPointerCapture(ev.pointerId);
      container.classList.add('grabbing');
    }
    if (vertical) scroller.scrollTop = grab.scroll - d; else scroller.scrollLeft = grab.scroll - d;
  });
  const letGo = (ev) => {
    if (!grab || ev.pointerId !== grab.id) return;
    const { moved } = grab;
    grab = null;
    if (!moved) return;
    container.classList.remove('grabbing');
    const swallow = (c) => { c.preventDefault(); c.stopPropagation(); };
    container.addEventListener('click', swallow, { capture: true, once: true });
    setTimeout(() => container.removeEventListener('click', swallow, { capture: true }), 0);
  };
  scroller.addEventListener('pointerup', letGo);
  scroller.addEventListener('pointercancel', letGo);
  scroller.addEventListener('click', (ev) => {
    if (ev.target.closest('.fm-card, [data-grip]')) return;
    onScrub?.(timeAt(ev));
  });
  // A plain mouse wheel moves a sideways strip too (a trackpad already swipes it); at either end the page scrolls on.
  if (wheel && !vertical) {
    scroller.addEventListener('wheel', (ev) => {
      if (ev.ctrlKey || Math.abs(ev.deltaX) >= Math.abs(ev.deltaY)) return;
      const max = scroller.scrollWidth - scroller.clientWidth;
      if ((ev.deltaY < 0 && scroller.scrollLeft <= 0) || (ev.deltaY > 0 && scroller.scrollLeft >= max - 1)) return;
      ev.preventDefault();
      scroller.scrollLeft += ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
    }, { passive: false });
  }
  scroller.addEventListener('keydown', (ev) => {
    const keys = vertical ? { ArrowUp: -1, ArrowDown: 1 } : { ArrowLeft: -1, ArrowRight: 1 };
    if (keys[ev.key] === undefined || ev.target !== scroller) return;
    ev.preventDefault();
    const v = vertical ? scroller.scrollTop : scroller.scrollLeft;
    onScrub?.(Math.max(0, v / PPS + keys[ev.key] * (ev.shiftKey ? 2 : 0.5)));
  });

  return {
    layout,
    setTime,
    refresh(d, sel) { doc = d; selectedId = sel; drawItems(); },
    get vertical() { return vertical; }
  };
}

// One strand per dancer from their place in the line-up (left to right) before the move to their place after it.
function strands(spots, a, b, vertical) {
  const rank = (s) => {
    const order = [...spots].sort((x, y) => (s.pos[x.id]?.x ?? 0) - (s.pos[y.id]?.x ?? 0) || (s.pos[x.id]?.y ?? 0) - (s.pos[y.id]?.y ?? 0));
    return new Map(order.map((d, i) => [d.id, i]));
  };
  const ra = rank(a), rb = rank(b);
  const lane = (i) => (10 + (i / Math.max(1, spots.length - 1)) * 80).toFixed(1);
  const paths = spots.map((d) => {
    const y1 = lane(ra.get(d.id)), y2 = lane(rb.get(d.id));
    const p = vertical ? `M${y1} 0 C${y1} 50 ${y2} 50 ${y2} 100` : `M0 ${y1} C50 ${y1} 50 ${y2} 100 ${y2}`;
    return `<path d="${p}" stroke="${d.color}"/>`;
  }).join('');
  return `<svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">${paths}</svg>`;
}

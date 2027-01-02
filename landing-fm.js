// The landing's formations demo runs the app's own stage and timeline (the same modules the Formations screen uses),
// with its styles taken from app/app.css (tools/fm-css.js), so it looks and moves exactly like the app.
// The plan is the sample project's: seven dancers, five formations, on a 98 BPM count. You're number 1, watching as a
// dancer does: your dot stands out, and a hint and an arrow show where you go next.
import { createStage } from '/app/formation-stage.js';
import { createTimeline } from '/app/formation-timeline.js';
import { positionsAt, sceneAt, sortScenes, planLength, countLabel, beat, clock, nextMove, moveWords, untilWords } from '/app/formation-model.js';
import { ic } from '/app/icons.js';

const ME = 'me';
const crew = ['Jin Park', 'Dani Cruz', 'Maya Chen', 'Leo Kim', 'Ari Lee', 'Sofia Reyes'];
const colors = ['#7b6cff', '#3b9eff', '#13b5ad', '#f0609e', '#e8b007', '#f27a2e', '#2fbf5b'];
const spots = colors.map((color, k) => ({ id: `s${k + 1}`, number: k + 1, color, member_id: k === 0 ? ME : `m${k}`, name: '' }));
const names = Object.fromEntries([[ME, 'Hope Kim'], ...crew.map((n, k) => [`m${k + 1}`, n])]);
// From the sample project (supabase/migrations/…087_formations_more.sql): x from stage right to stage left, y from the front.
const shapes = [
  [[0, 1], [-1, 1.75], [1, 1.75], [-2, 2.5], [2, 2.5], [-3, 3.25], [3, 3.25]],
  [[-0.75, 1.5], [-2.25, 1.5], [0.75, 1.5], [2.25, 1.5], [-1.5, 3], [0, 3], [1.5, 3]],
  [[0, 2.75], [-3, 1], [-2, 1.5], [-1, 2], [1, 3.25], [2, 3.75], [3, 4.25]],
  [[0, 1], [-1, 2], [1, 2], [-2, 3], [0, 3], [2, 3], [0, 4]],
  [[0, 1.75], [-1, 1.9], [1, 1.9], [-2, 2.2], [2, 2.2], [-3, 2.6], [3, 2.6]]
];
const times = [[1.25, 4.9], [7.37, 2.45], [13.49, 1.5], [15.94, 2.45], [28.19, 2.45]];
const labels = ['Hook groove', 'Squats', 'Walk-up', 'Formation change', 'Ending pose'];
const notes = ['', 'Front row low, back row high. Keep the gaps even.', '', 'Front row steps up on 5-6 while the back row splits. Nobody crosses in front of number 1.', 'Hold still for two counts after the last hit.'];
const scenes = shapes.map((pts, i) => ({ id: `f${i + 1}`, at: times[i][0], hold: times[i][1], label: labels[i], note: notes[i], pos: Object.fromEntries(pts.map(([x, y], k) => [spots[k].id, { x, y }])) }));
const stageSize = { half: 4, depth: 5 };
const counts = { bpm: 98, start: 0 };
const sections = [{ name: 'Intro', start: 0, end: 7.35 }, { name: 'Verse', start: 7.35, end: 15.9 }, { name: 'Pre-chorus', start: 15.9, end: 25.7 }, { name: 'Chorus', start: 25.7, end: 33 }];

export function mountFormations(root, { autoplay = true } = {}) {
  const box = root.querySelector('[data-stage]');
  const hint = root.querySelector('[data-hint]');
  const memo = root.querySelector('[data-memo]');
  const playBtn = root.querySelector('[data-play]');
  const length = planLength(scenes);
  let view = 'audience', t = 0, playing = false, last = 0, raf = 0, visible = false, userPaused = false;

  const stage = createStage(box, {});
  stage.set({ stage: stageSize, spots, names, me: ME, view });
  // Scrolling the timeline scrubs, as in the app, but only when a person does it (not when it's laid out again).
  const tlHost = root.querySelector('[data-timeline]');
  let touched = 0;
  ['pointerdown', 'wheel', 'keydown', 'touchstart', 'click'].forEach((ev) => tlHost.addEventListener(ev, () => { touched = performance.now(); }, { passive: true }));
  // On the landing page a mouse wheel scrolls the page, not the demo's timeline (drag and click still work).
  const tl = createTimeline(tlHost, {
    wheel: false,
    onScrub: (x) => { if (performance.now() - touched > 1500) return; pause(); userPaused = true; seek(x); },
    onPick: (id) => { pause(); userPaused = true; seek(scenes.find((s) => s.id === id).at); }
  });
  const doc = { stage: stageSize, spots, scenes, counts, sections };
  const relayout = () => { tl.layout(doc, length, null); tl.setTime(t); };
  new ResizeObserver(relayout).observe(root.querySelector('[data-timeline]'));
  root.querySelector('[data-len]').textContent = `/ ${clock(length)}`;

  function paint() {
    const mine = spots[0];
    const move = nextMove(scenes, mine.id, t);
    const soon = move && move.leaveAt - t <= beat(counts) * 8 ? move : null;
    stage.render(positionsAt(scenes, spots, t), { next: soon });
    hint.textContent = move ? `You’re number ${mine.number}. Next ${untilWords(t, move.leaveAt, counts)}: ${moveWords(move.from, move.to)}.`
      : `You’re number ${mine.number}. ${view === 'dancer' ? 'Left and right are as you face the audience.' : 'Switch to Dancer view to see it as you face the audience.'}`;
    const note = (sceneAt(sortScenes(scenes), t)?.note || '').trim();
    if (memo.textContent !== note) memo.textContent = note;
    memo.hidden = !note;
    root.querySelector('[data-now]').textContent = clock(t);
    const c = countLabel(t, counts);
    root.querySelector('[data-count]').textContent = c ? `Count ${c}` : '';
  }
  function seek(x) { t = Math.max(0, Math.min(length, x)); tl.setTime(t); paint(); }
  function frame(now) {
    if (!playing) return;
    t += (now - last) / 1000; last = now;
    if (t >= length) t = 0;
    tl.setTime(t); paint();
    raf = requestAnimationFrame(frame);
  }
  function play() { if (playing) return; playing = true; last = performance.now(); raf = requestAnimationFrame(frame); playBtn.innerHTML = ic('pause', 'solo'); playBtn.setAttribute('aria-label', 'Pause'); }
  function pause() { playing = false; cancelAnimationFrame(raf); playBtn.innerHTML = ic('play', 'solo'); playBtn.setAttribute('aria-label', 'Play'); }
  playBtn.addEventListener('click', () => { if (playing) { pause(); userPaused = true; } else { play(); userPaused = false; } });
  root.querySelectorAll('[data-view]').forEach((b) => b.addEventListener('click', () => {
    view = b.dataset.view;
    root.querySelectorAll('[data-view]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    stage.set({ view }); paint();
  }));
  // Plays while on screen, like pressing Play in the app; holds still on the first formation for reduced motion.
  new IntersectionObserver(([e]) => {
    visible = e.isIntersecting;
    if (visible && autoplay && !userPaused) play(); else if (!visible) pause();
  }, { threshold: 0.35 }).observe(root);
  pause();
  seek(scenes[0].at + 0.5);
}

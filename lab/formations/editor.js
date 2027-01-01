// The formation editor: stage, timeline, and four tabs (Dancers, Formations, Music, Notes).
// Phones: everything stacked, thumb-reachable controls at the bottom. Wide screens: stage on the left, the
// timeline running down the right (the tablet layout).
import { PRESETS, applyPreset, presetPoints, positionsAt, sceneAt, sceneEnd, sortScenes, crowded, countLabel, clock, clockFine, step, snapTime, beat, moveScene, resizeScene, pieceLength, uid, newDancers, PALETTE, MAX_DANCERS, dancerLabel } from './model.js';
import { getPiece, savePiece, deletePiece, putMedia, mediaUrl, mediaDuration } from './store.js';
import { createStage, thumb } from './stage.js';
import { createTimeline, peaksOf } from './timeline.js';
import { createClock } from './clock.js';
import { $, $$, esc, ic, toast, sheet, menu, pickFile } from './ui.js';

const WIDE = '(min-width: 900px)';
const clone = (v) => JSON.parse(JSON.stringify(v));

export function mountEditor(root, id, { go }) {
  let piece = getPiece(id);
  if (!piece) { root.innerHTML = '<div class="fm-empty"><p>This piece isn’t here anymore.</p><a class="fm-btn" href="#/">All pieces</a></div>'; return () => {}; }
  piece = clone(piece);

  let tab = 'formations';
  let selId = sortScenes(piece.scenes)[0]?.id || null;
  let selDancer = null;
  let past = [], future = [];
  let dragging = false;
  let saveTimer = 0;
  let mediaEl = null;
  const cleanups = [];

  root.innerHTML = `
  <div class="fm-editor" data-tab="formations">
    <header class="fm-top">
      <a class="fm-icon-btn" href="#/" aria-label="All pieces">${ic('back')}</a>
      <div class="fm-title"><button type="button" class="fm-title-btn" data-rename>${esc(piece.title)}</button><span class="fm-status" data-status>Saved</span></div>
      <button type="button" class="fm-icon-btn" data-more aria-label="More">${ic('vmore')}</button>
    </header>
    <div class="fm-video" data-video hidden><span class="fm-badge">${ic('video')}Choreo video</span></div>
    <div class="fm-stage-wrap" data-stage><p class="fm-hint" data-hint aria-live="polite"></p></div>
    <div class="fm-controls">
      <button type="button" class="fm-play" data-play aria-label="Play">${ic('play', 'solo')}</button>
      <div class="fm-time"><b data-now>00:00</b><span data-len> / 00:00</span><em data-count></em></div>
      <div class="fm-control-group">
        <button type="button" class="fm-chip" data-shift="-1" title="Start this formation earlier"><span data-shift-label>−½</span></button>
        <button type="button" class="fm-chip" data-shift="1" title="Start this formation later"><span data-shift-label>+½</span></button>
      </div>
      <button type="button" class="fm-icon-btn danger" data-delete aria-label="Delete this formation">${ic('trash')}</button>
      <span class="fm-divider" aria-hidden="true"></span>
      <button type="button" class="fm-icon-btn" data-undo aria-label="Undo">${ic('undo')}</button>
      <button type="button" class="fm-icon-btn flip" data-redo aria-label="Redo">${ic('undo')}</button>
      <button type="button" class="fm-add" data-add>${ic('plus')}<span>Formation</span></button>
    </div>
    <div class="fm-timeline" data-timeline></div>
    <div class="fm-panel" data-panel></div>
    <nav class="fm-tabs" aria-label="Piece">
      <button type="button" data-tab-btn="dancers">${ic('people')}<span>Dancers</span></button>
      <button type="button" data-tab-btn="formations" aria-current="page">${ic('layers')}<span>Formations</span></button>
      <button type="button" data-tab-btn="music">${ic('music')}<span>Music</span></button>
      <button type="button" data-tab-btn="notes">${ic('note')}<span>Notes</span></button>
    </nav>
  </div>`;
  const ed = $('.fm-editor', root);

  // ---------- Saving and history ----------
  const snapshot = () => JSON.stringify({ title: piece.title, dancers: piece.dancers, scenes: piece.scenes, music: piece.music, notes: piece.notes, stage: piece.stage });
  const restore = (s) => { Object.assign(piece, JSON.parse(s)); if (!piece.scenes.some((x) => x.id === selId)) selId = sortScenes(piece.scenes)[0]?.id; };
  function checkpoint() { past.push(snapshot()); if (past.length > 100) past.shift(); future = []; }
  function changed({ layout = false } = {}) {
    status('Saving…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const saved = savePiece(piece);
      status(saved ? 'Saved' : 'Couldn’t save: this browser’s storage is full');
      if (saved) piece.updatedAt = saved.updatedAt;
    }, 350);
    paintControls();
    if (layout) relayout(); else tl.refresh(piece, selId);
    paintStage();
  }
  const status = (t) => { $('[data-status]', ed).textContent = t; };
  function undo() { if (!past.length) return; future.push(snapshot()); restore(past.pop()); stage.build(piece.dancers); changed({ layout: true }); paintPanel(); }
  function redo() { if (!future.length) return; past.push(snapshot()); restore(future.pop()); stage.build(piece.dancers); changed({ layout: true }); paintPanel(); }

  // ---------- Clock, stage, timeline ----------
  const clockObj = createClock({ length: () => pieceLength(piece) });
  const stage = createStage($('[data-stage]', ed), {
    stage: piece.stage,
    editable: true,
    onSelect: (dancerId) => { selDancer = dancerId; if (dancerId) editHere(); paintStage(); paintHint(); paintPanel(); },
    onMove: (dancerId, p) => {
      if (!dragging) { checkpoint(); dragging = true; }
      const s = editHere();
      if (!s) return;
      s.pos[dancerId] = p;
      paintStage();
    },
    onMoveEnd: () => { dragging = false; changed(); }
  });
  stage.build(piece.dancers);

  let tl = null;
  function relayout() {
    const vertical = window.matchMedia(WIDE).matches;
    if (!tl || tl.vertical !== vertical) {
      const host = $('[data-timeline]', ed);
      host.className = 'fm-timeline';
      host.textContent = '';
      tl = createTimeline(host, {
        vertical,
        onScrub: (t) => { if (clockObj.playing) clockObj.pause(); clockObj.seek(t); },
        onPick: (sceneId) => { const s = piece.scenes.find((x) => x.id === sceneId); selId = sceneId; clockObj.seek(s.at); tl.refresh(piece, selId); },
        onResize: (sceneId, hold) => { if (!dragging) { checkpoint(); dragging = true; } piece.scenes = resizeScene(piece.scenes, sceneId, hold); tl.refresh(piece, selId); paintStage(); },
        onResizeEnd: () => { dragging = false; changed({ layout: true }); }
      });
      if (peaks) tl.setPeaks(peaks);
    }
    tl.layout(piece, pieceLength(piece), selId);
    tl.setTime(clockObj.time);
  }
  const mq = window.matchMedia(WIDE);
  const onMq = () => relayout();
  mq.addEventListener('change', onMq);
  cleanups.push(() => mq.removeEventListener('change', onMq));
  const ro = new ResizeObserver(() => { if (tl) { tl.layout(piece, pieceLength(piece), selId); tl.setTime(clockObj.time); } });
  ro.observe($('[data-timeline]', ed));
  cleanups.push(() => ro.disconnect());

  const selected = () => piece.scenes.find((s) => s.id === selId) || null;
  const inHold = (s, t) => s && t >= s.at - 0.001 && t <= sceneEnd(s) + 0.001;
  // Editing always happens on a formation: between two, the playhead jumps to the one you're changing.
  function editHere() {
    const s = selected();
    if (!s) return null;
    if (!inHold(s, clockObj.time)) clockObj.seek(s.at);
    return s;
  }

  function paintStage() {
    const t = clockObj.time;
    const s = selected();
    const holding = !clockObj.playing && inHold(s, t);
    const pos = holding ? s.pos : positionsAt(piece.scenes, piece.dancers, t);
    const list = sortScenes(piece.scenes);
    const prev = holding ? list[list.findIndex((x) => x.id === s.id) - 1] : null;
    stage.render(pos, { selectedId: selDancer, crowd: holding ? crowded(s.pos) : new Set(), ghost: prev ? prev.pos : null });
    paintHint(holding, pos);
  }

  function paintHint(holding = true) {
    const hint = $('[data-hint]', ed);
    const s = selected();
    const list = sortScenes(piece.scenes);
    const n = list.findIndex((x) => x.id === s?.id) + 1;
    const d = piece.dancers.find((x) => x.id === selDancer);
    const close = holding && s ? crowded(s.pos).size : 0;
    hint.classList.toggle('warn', close > 0);
    if (clockObj.playing) hint.textContent = '';
    else if (list.length === 1) hint.textContent = 'Add a second formation to watch everyone move.';
    else if (!holding) hint.textContent = `On the way to formation ${Math.min(list.length, n + 1)}. Tap a dancer to edit formation ${n}.`;
    else if (close) hint.textContent = `${close} dancers are standing too close to each other.`;
    else if (d) hint.textContent = `${dancerLabel(d)} is picked. Drag, or use the arrows.`;
    else hint.textContent = n > 1 ? `Formation ${n}. Faint dots show formation ${n - 1}.` : `Formation ${n}. Drag dancers, or pick a shape below.`;
  }

  function paintControls() {
    const t = clockObj.time;
    $('[data-now]', ed).textContent = clock(t);
    $('[data-len]', ed).textContent = ` / ${clock(pieceLength(piece))}`;
    const c = countLabel(t, piece.music);
    $('[data-count]', ed).textContent = c ? `Count ${c}` : '';
    $('[data-play]', ed).innerHTML = ic(clockObj.playing ? 'pause' : 'play', 'solo');
    $('[data-play]', ed).setAttribute('aria-label', clockObj.playing ? 'Pause' : 'Play');
    const counts = Boolean(beat(piece.music));
    $$('[data-shift-label]', ed)[0].textContent = counts ? '−½' : '−0.5';
    $$('[data-shift-label]', ed)[1].textContent = counts ? '+½' : '+0.5';
    $$('[data-shift]', ed).forEach((b) => b.setAttribute('aria-label', `Start this formation ${counts ? 'half a count' : 'half a second'} ${b.dataset.shift === '-1' ? 'earlier' : 'later'}`));
    $('[data-undo]', ed).disabled = !past.length;
    $('[data-redo]', ed).disabled = !future.length;
    $('[data-delete]', ed).disabled = piece.scenes.length < 2;
  }

  let lastSel = selId;
  cleanups.push(clockObj.on((t, playing) => {
    // While playing (or scrubbing), the highlighted card follows the playhead.
    if (!dragging) {
      const s = sceneAt(piece.scenes, t);
      if (s && s.id !== selId && (playing || !inHold(selected(), t))) selId = s.id;
    }
    if (selId !== lastSel) { lastSel = selId; tl?.refresh(piece, selId); if (tab === 'formations') paintPanel(); }
    tl?.setTime(t);
    paintStage();
    paintControls();
    paintMusicClock();
  }));

  // ---------- Media ----------
  let peaks = null;
  async function loadMedia() {
    mediaEl?.remove();
    mediaEl = null;
    peaks = null;
    tl?.setPeaks(null);
    const box = $('[data-video]', ed);
    box.hidden = true;
    const m = piece.music;
    if (!m?.key) { clockObj.attach(null); return; }
    const url = await mediaUrl(m.key);
    if (!url) { toast('The music file isn’t in this browser anymore. Add it again in Music.'); clockObj.attach(null); return; }
    const el = document.createElement(m.kind === 'video' ? 'video' : 'audio');
    el.src = url;
    el.preload = 'auto';
    el.playsInline = true;
    el.setAttribute('playsinline', '');
    if (m.kind === 'video') { box.prepend(el); box.hidden = m.showVideo === false; } else { el.hidden = true; ed.appendChild(el); }
    mediaEl = el;
    clockObj.attach(el);
    el.addEventListener('loadedmetadata', () => { relayout(); paintControls(); }, { once: true });
    peaksOf(url).then((p) => { peaks = p; tl?.setPeaks(p); }).catch(() => {});
  }
  cleanups.push(() => { mediaEl?.pause(); mediaEl?.remove(); });

  // ---------- Controls ----------
  ed.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button, a');
    if (!b) return;
    if (b.matches('[data-play]')) clockObj.toggle();
    else if (b.matches('[data-undo]')) undo();
    else if (b.matches('[data-redo]')) redo();
    else if (b.matches('[data-add]')) addFormation();
    else if (b.matches('[data-delete]')) removeFormation();
    else if (b.matches('[data-shift]')) shift(Number(b.dataset.shift));
    else if (b.matches('[data-tab-btn]')) setTab(b.dataset.tabBtn);
    else if (b.matches('[data-rename]')) rename();
    else if (b.matches('[data-more]')) more(b);
  });

  function addFormation() {
    checkpoint();
    const list = sortScenes(piece.scenes);
    const cur = selected() || list[list.length - 1];
    const b = beat(piece.music);
    const move = b ? b * 4 : 1.5, hold = b ? b * 4 : 2;
    const t = clockObj.time;
    const last = list[list.length - 1];
    // After the last one, a new formation goes where the playhead is (if there's room); otherwise right after this one.
    let at = cur === last && t > sceneEnd(last) + 0.5 ? snapTime(t, piece.music) : snapTime(sceneEnd(cur) + move, piece.music);
    const s = { id: uid(), at, hold, label: '', pos: clone(positionsAt(piece.scenes, piece.dancers, sceneEnd(cur))) };
    for (const d of piece.dancers) { const p = s.pos[d.id]; if (p) { delete p.moving; } }
    // Later formations slide along to make room.
    const need = at + hold + 0.1;
    const after = list.filter((x) => x.at > cur.at && x.id !== cur.id);
    const push = after.length && after[0].at < need ? need - after[0].at + move : 0;
    piece.scenes = [...piece.scenes.map((x) => (push && x.at > cur.at ? { ...x, at: x.at + push } : x)), s];
    selId = s.id;
    clockObj.seek(at);
    changed({ layout: true });
    paintPanel();
    if (piece.scenes.length === 2) toast('Press play to watch everyone move.');
  }
  function removeFormation() {
    if (piece.scenes.length < 2) return;
    checkpoint();
    const list = sortScenes(piece.scenes);
    const i = list.findIndex((x) => x.id === selId);
    piece.scenes = piece.scenes.filter((x) => x.id !== selId);
    const next = sortScenes(piece.scenes)[Math.max(0, i - 1)];
    selId = next.id;
    clockObj.seek(next.at);
    changed({ layout: true });
    toast('Formation deleted. Undo brings it back.');
  }
  function shift(dir) {
    const s = selected();
    if (!s) return;
    checkpoint();
    piece.scenes = moveScene(piece.scenes, s.id, s.at + dir * step(piece.music));
    clockObj.seek(piece.scenes.find((x) => x.id === s.id).at);
    changed({ layout: true });
  }
  async function rename() {
    const v = await sheet({ title: 'Rename piece', body: `<label class="fm-field"><span>Name</span><input maxlength="80" value="${esc(piece.title)}" /></label>`, actions: [{ label: 'Cancel', value: null }, { label: 'Save', kind: 'primary', read: (n) => n.querySelector('input').value.trim() || false }] });
    if (!v) return;
    checkpoint();
    piece.title = v;
    $('[data-rename]', ed).textContent = v;
    changed();
  }
  function more(anchor) {
    menu(anchor, [
      { label: 'Review a practice video', run: () => go(`#/p/${piece.id}/practice`) },
      { label: 'Flip left and right (this formation)', run: () => { const s = selected(); if (!s) return; checkpoint(); for (const k of Object.keys(s.pos)) s.pos[k] = { ...s.pos[k], x: -s.pos[k].x }; changed(); } },
      { label: 'Duplicate piece', run: () => { const copy = clone(piece); copy.id = uid(); copy.title = `${piece.title} (copy)`; copy.sample = false; copy.practices = []; savePiece(copy); go(`#/p/${copy.id}`); } },
      { label: 'Delete piece', danger: true, run: async () => { const ok = await sheet({ title: 'Delete this piece?', body: `<p>“${esc(piece.title)}”, its formations and any videos added here are removed from this browser.</p>`, actions: [{ label: 'Cancel', value: false }, { label: 'Delete', kind: 'danger', value: true }] }); if (ok) { deletePiece(piece.id); go('#/'); } } }
    ]);
  }

  // Keyboard: space plays, ⌘/Ctrl+Z undoes, ⇧ redoes.
  const onKey = (ev) => {
    if (ev.target.closest('input, textarea, select, [contenteditable]')) return;
    if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); ev.shiftKey ? redo() : undo(); }
    else if (ev.key === ' ' && !ev.target.closest('.dancer')) { ev.preventDefault(); clockObj.toggle(); }
  };
  document.addEventListener('keydown', onKey);
  cleanups.push(() => document.removeEventListener('keydown', onKey));

  // ---------- Tabs ----------
  function setTab(next) {
    tab = next;
    ed.dataset.tab = next;
    $$('[data-tab-btn]', ed).forEach((b) => (b.dataset.tabBtn === next ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current')));
    paintPanel();
    if (next === 'formations') requestAnimationFrame(relayout);
  }

  function paintPanel() {
    const panel = $('[data-panel]', ed);
    if (tab === 'formations') return paintFormationsPanel(panel);
    if (tab === 'dancers') return paintDancers(panel);
    if (tab === 'music') return paintMusic(panel);
    return paintNotes(panel);
  }

  function paintFormationsPanel(panel) {
    const s = selected();
    const n = piece.dancers.length;
    const who = piece.dancers.find((d) => d.id === selDancer);
    const focusLabel = document.activeElement?.matches?.('[data-label]');
    panel.innerHTML = `
      <div class="fm-presets" role="group" aria-label="Shapes">${PRESETS.map((p) => `<button type="button" class="fm-preset" data-preset="${p.id}">${thumb(presetPoints(p.id, n), piece.dancers.map((d) => d.color), { w: 64, h: 30, r: 2.6 })}<span>${p.name}</span></button>`).join('')}</div>
      <div class="fm-nudge" role="group" aria-label="Move ${who ? esc(dancerLabel(who)) : 'everyone'}">
        <button type="button" class="fm-key" data-nudge="-1,0" aria-label="Left">${ic('back')}</button>
        <button type="button" class="fm-key" data-nudge="0,1" aria-label="Back, away from the audience">${ic('up')}</button>
        <button type="button" class="fm-key" data-nudge="0,-1" aria-label="Front, toward the audience">${ic('down')}</button>
        <button type="button" class="fm-key" data-nudge="1,0" aria-label="Right">${ic('right')}</button>
      </div>
      <p class="fm-nudge-who">Arrows move <b>${who ? esc(dancerLabel(who)) : 'everyone'}</b>${who ? ' · <button type="button" class="fm-link" data-unpick>Move everyone instead</button>' : ''}</p>
      <label class="fm-field fm-label-field"><span>Formation name <small>optional</small></span><input data-label maxlength="40" placeholder="Intro, Chorus 1…" value="${esc(s?.label || '')}" /></label>`;
    if (focusLabel) $('[data-label]', panel).focus();
  }

  function paintDancers(panel) {
    panel.innerHTML = `
      <div class="fm-panel-head"><h2>Dancers <span>${piece.dancers.length}</span></h2><button type="button" class="fm-btn" data-add-dancer ${piece.dancers.length >= MAX_DANCERS ? 'disabled' : ''}>${ic('plus')}Add</button></div>
      <p class="fm-muted">A spot without a name shows as a dashed circle, ready for whoever takes it.</p>
      <ul class="fm-dancers">${piece.dancers.map((d) => `
        <li data-dancer="${d.id}">
          <button type="button" class="fm-swatch" style="--c:${d.color}" data-color aria-label="Change color">${d.number}</button>
          <input data-name maxlength="30" placeholder="Spot ${d.number}" value="${esc(d.name)}" aria-label="Name of dancer ${d.number}" />
          <button type="button" class="fm-icon-btn" data-remove-dancer aria-label="Remove ${esc(dancerLabel(d))}" ${piece.dancers.length < 2 ? 'disabled' : ''}>${ic('x')}</button>
        </li>`).join('')}</ul>`;
  }

  function paintMusic(panel) {
    const m = piece.music || {};
    const hasFile = Boolean(m.key);
    panel.innerHTML = `
      <div class="fm-panel-head"><h2>Music</h2></div>
      ${hasFile ? `
        <div class="fm-file">${ic(m.kind === 'video' ? 'video' : 'music')}<div><b>${esc(m.name || 'Music')}</b><span>${m.kind === 'video' ? 'Choreo video' : 'Song'}${m.duration ? ` · ${clock(m.duration)}` : ''}</span></div>
          <button type="button" class="fm-btn" data-pick-media>Replace</button><button type="button" class="fm-icon-btn" data-remove-media aria-label="Remove">${ic('trash')}</button></div>
        ${m.kind === 'video' ? `<label class="fm-check"><input type="checkbox" data-show-video ${m.showVideo === false ? '' : 'checked'} /> Show the video above the stage</label>` : ''}`
      : `<div class="fm-drop"><p><b>Add the choreo video or the song.</b> Formations follow it as it plays, and you can line them up with the moves.</p><div class="fm-row"><button type="button" class="fm-btn primary" data-pick-media="video">${ic('video')}Choreo video</button><button type="button" class="fm-btn" data-pick-media="audio">${ic('music')}Song</button></div><p class="fm-muted">The file stays on this device.</p></div>`}
      <section class="fm-tempo">
        <h3>Counts</h3>
        <p class="fm-muted">With the tempo and where count 1 is, times read as counts (3·5 is eight 3, count 5) and formations snap to half counts.</p>
        <div class="fm-row">
          <label class="fm-field small"><span>Tempo (BPM)</span><input data-bpm type="number" inputmode="decimal" min="40" max="240" step="0.1" value="${m.bpm || ''}" placeholder="e.g. 100" /></label>
          <button type="button" class="fm-btn" data-tap>Tap along</button>
        </div>
        <div class="fm-row fm-transport">
          <button type="button" class="fm-play small" data-play aria-label="Play">${ic(clockObj.playing ? 'pause' : 'play', 'solo')}</button>
          <span class="fm-mono" data-music-now>${clockFine(clockObj.time)}</span>
          <button type="button" class="fm-btn" data-count1>Count 1 is here</button>
        </div>
        <p class="fm-muted" data-count1-at>${m.countStart !== null && m.countStart !== undefined ? `Count 1 is at ${clockFine(m.countStart)}.` : 'Play to the first beat of the dance, then press “Count 1 is here”.'}</p>
      </section>`;
  }
  function paintMusicClock() {
    if (tab !== 'music') return;
    const n = $('[data-music-now]', ed);
    if (n) n.textContent = clockFine(clockObj.time);
    const p = $('.fm-transport [data-play]', ed);
    if (p) p.innerHTML = ic(clockObj.playing ? 'pause' : 'play', 'solo');
  }

  function paintNotes(panel) {
    const list = sortScenes(piece.scenes);
    panel.innerHTML = `
      <div class="fm-panel-head"><h2>Notes</h2></div>
      <label class="fm-field"><span>For the whole piece</span><textarea data-notes rows="5" placeholder="Who leads where, spacing reminders, what to run first…">${esc(piece.notes || '')}</textarea></label>
      <h3>Formations</h3>
      <ol class="fm-scene-names">${list.map((s, i) => `<li><span>${i + 1}</span><input data-scene-label="${s.id}" maxlength="40" placeholder="Formation ${i + 1}" value="${esc(s.label || '')}" /><em>${countLabel(s.at, piece.music) || clock(s.at)}</em></li>`).join('')}</ol>`;
  }

  // Panel events
  const panel = $('[data-panel]', ed);
  panel.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.matches('[data-preset]')) {
      const s = editHere();
      if (!s) return;
      checkpoint();
      s.pos = applyPreset(b.dataset.preset, piece.dancers, s.pos, piece.stage);
      changed();
    } else if (b.matches('[data-nudge]')) {
      const s = editHere();
      if (!s) return;
      const [dx, dy] = b.dataset.nudge.split(',').map(Number);
      checkpoint();
      const ids = selDancer ? [selDancer] : Object.keys(s.pos);
      const { half, depth } = piece.stage;
      // Everyone moves together, so the shape keeps; nobody steps off the stage.
      const can = ids.every((k) => { const p = s.pos[k]; const x = p.x + dx * 0.5, y = p.y + dy * 0.5; return x >= -half + 0.25 && x <= half - 0.25 && y >= 0.25 && y <= depth - 0.25; });
      if (!can) { past.pop(); toast('That would step off the stage.'); return; }
      for (const k of ids) s.pos[k] = { x: s.pos[k].x + dx * 0.5, y: s.pos[k].y + dy * 0.5 };
      changed();
    } else if (b.matches('[data-unpick]')) { selDancer = null; paintStage(); paintPanel(); }
    else if (b.matches('[data-add-dancer]')) addDancer();
    else if (b.matches('[data-remove-dancer]')) removeDancer(b.closest('[data-dancer]').dataset.dancer);
    else if (b.matches('[data-color]')) {
      const d = piece.dancers.find((x) => x.id === b.closest('[data-dancer]').dataset.dancer);
      checkpoint();
      d.color = PALETTE[(PALETTE.indexOf(d.color) + 1) % PALETTE.length];
      stage.paintLabels(); changed(); paintPanel();
    } else if (b.matches('[data-pick-media]')) pickMedia(b.dataset.pickMedia || piece.music?.kind || 'video');
    else if (b.matches('[data-remove-media]')) { checkpoint(); piece.music = { ...piece.music, key: null, kind: null, name: null, duration: null }; await loadMedia(); changed({ layout: true }); paintPanel(); }
    else if (b.matches('[data-tap]')) tapTempo(b);
    else if (b.matches('[data-count1]')) { checkpoint(); piece.music = { ...(piece.music || {}), countStart: Math.round(clockObj.time * 100) / 100 }; changed({ layout: true }); paintPanel(); toast(piece.music.bpm ? 'Count 1 set. The timeline now reads in counts.' : 'Count 1 set. Add the tempo to see counts.'); }
  });
  panel.addEventListener('input', (ev) => {
    const t = ev.target;
    if (typed && t.matches('[data-name], [data-label], [data-scene-label], [data-notes]')) { past.push(typed); future = []; typed = null; }
    if (t.matches('[data-name]')) {
      const d = piece.dancers.find((x) => x.id === t.closest('[data-dancer]').dataset.dancer);
      d.name = t.value;
      stage.paintLabels();
      changed();
    } else if (t.matches('[data-label]')) { const s = selected(); if (s) { s.label = t.value; changed(); } }
    else if (t.matches('[data-scene-label]')) { const s = piece.scenes.find((x) => x.id === t.dataset.sceneLabel); s.label = t.value; changed(); }
    else if (t.matches('[data-notes]')) { piece.notes = t.value; changed(); }
  });
  // Typing in a field is one undo step: the checkpoint is taken as the field is entered.
  let typed = null;
  panel.addEventListener('focusin', (ev) => { if (ev.target.matches('[data-name], [data-label], [data-scene-label], [data-notes]')) typed = snapshot(); });
  panel.addEventListener('change', (ev) => {
    const t = ev.target;
    if (t.matches('[data-bpm]')) {
      const v = Number(t.value);
      checkpoint();
      piece.music = { ...(piece.music || {}), bpm: v >= 40 && v <= 240 ? Math.round(v * 10) / 10 : null, countStart: piece.music?.countStart ?? 0 };
      changed({ layout: true });
      paintPanel();
    } else if (t.matches('[data-show-video]')) {
      piece.music = { ...piece.music, showVideo: t.checked };
      $('[data-video]', ed).hidden = !t.checked;
      changed();
    }
  });

  let taps = [];
  function tapTempo(b) {
    const now = performance.now();
    taps = taps.filter((x) => now - x < 2500);
    taps.push(now);
    if (taps.length < 4) { b.textContent = `Tap along (${4 - taps.length} more)`; return; }
    const gaps = taps.slice(1).map((x, i) => x - taps[i]);
    const bpm = Math.round((60000 / (gaps.reduce((a, c) => a + c, 0) / gaps.length)) * 10) / 10;
    if (bpm < 40 || bpm > 240) return;
    checkpoint();
    piece.music = { ...(piece.music || {}), bpm, countStart: piece.music?.countStart ?? 0 };
    changed({ layout: true });
    paintPanel();
    $('[data-tap]', ed).textContent = `Tap along · ${bpm} BPM`;
  }

  async function pickMedia(kind) {
    const file = await pickFile(kind === 'audio' ? 'audio/*' : 'video/*');
    if (!file) return;
    const key = `piece:${piece.id}:${uid()}`;
    try { await putMedia(key, file); } catch { toast('Couldn’t keep that file in this browser. Try a smaller one.'); return; }
    const url = await mediaUrl(key);
    const duration = await mediaDuration(url, kind);
    checkpoint();
    piece.music = { ...(piece.music || {}), kind: file.type.startsWith('audio') ? 'audio' : 'video', key, name: file.name, duration, showVideo: true, countStart: piece.music?.countStart ?? 0 };
    await loadMedia();
    changed({ layout: true });
    paintPanel();
    toast('Added. Press play: the formations follow it.');
  }

  function addDancer() {
    if (piece.dancers.length >= MAX_DANCERS) return;
    checkpoint();
    const [d] = newDancers(1);
    d.number = Math.max(0, ...piece.dancers.map((x) => x.number)) + 1;
    d.color = PALETTE[(d.number - 1) % PALETTE.length];
    piece.dancers.push(d);
    // A free spot near the front center in every formation.
    for (const s of piece.scenes) {
      const taken = Object.values(s.pos);
      let spot = { x: 0, y: 0.75 };
      outer: for (let r = 0; r < 16; r += 1) for (const dx of [0, -0.5, 0.5, -1, 1, -1.5, 1.5, -2, 2, -2.5, 2.5, -3, 3]) {
        const c = { x: dx, y: 0.75 + r * 0.5 };
        if (c.y > piece.stage.depth - 0.25) break outer;
        if (taken.every((p) => Math.hypot(p.x - c.x, p.y - c.y) >= 0.6)) { spot = c; break outer; }
      }
      s.pos[d.id] = spot;
    }
    stage.build(piece.dancers);
    changed();
    paintPanel();
    $(`[data-dancer="${d.id}"] [data-name]`, ed)?.focus();
  }
  function removeDancer(dancerId) {
    if (piece.dancers.length < 2) return;
    checkpoint();
    piece.dancers = piece.dancers.filter((d) => d.id !== dancerId);
    piece.dancers.forEach((d, i) => { d.number = i + 1; });
    for (const s of piece.scenes) delete s.pos[dancerId];
    if (selDancer === dancerId) selDancer = null;
    stage.build(piece.dancers);
    changed();
    paintPanel();
  }

  // ---------- Start ----------
  requestAnimationFrame(() => { relayout(); paintStage(); paintControls(); paintPanel(); });
  loadMedia();

  return () => { cleanups.forEach((fn) => fn()); clockObj.destroy(); clearTimeout(saveTimer); if (past.length) savePiece(piece); };
}


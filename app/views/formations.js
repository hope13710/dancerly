// Formations: who stands where, formation by formation, on the same clock as the project's choreo video.
// One plan per project (formation_plans, migration 086). The owner edits it (everyone too, if the project allows it);
// everyone else watches it move, their own spot marked.
// The same surfaces as Practice and the video screen: a dark player column (choreo video, stage, controls, timeline)
// and a side panel with the tools.
import { sb, $, $$, esc, toast, friendlyError, schema, takeUrl } from '../client.js';
import { ctx } from '../ctx.js';
import { ic } from '../icons.js';
import { track } from '../onboarding.js';
import { loadProject } from './project.js';
import { loadChoreo, choreoTitle, filePlayer, youtubePlayer } from './practice.js';
import { PRESETS, PALETTE, MAX_SPOTS, uid, applyPreset, presetPoints, positionsAt, sceneAt, sceneEnd, sortScenes, crowded, countLabel, beat, clock, step, snapTime, moveScene, resizeScene, planLength, newPlan, resizeStage, spotLabel, nextMove, moveWords, untilWords } from '../formation-model.js';
import { createStage, thumb } from '../formation-stage.js';
import { createTimeline } from '../formation-timeline.js';
import { loadPlan } from '../formation-mini.js';

const VIEW_KEY = 'looproom:formations-view';
const VIDEO_KEY = 'looproom:formations-video';
const read = (k, f) => { try { return localStorage.getItem(k) ?? f; } catch { return f; } };
const save = (k, v) => { try { localStorage.setItem(k, v); } catch {} };
const clone = (v) => JSON.parse(JSON.stringify(v));
export const canEditFormations = (p) => Boolean(schema.formations && (p.isOwner || p.project.members_edit_formations));

export { loadPlan };

// The Formations row on a project's Videos tab, under the choreo video.
export function formationsRow(projectId, plan) {
  const first = plan ? sortScenes(plan.scenes)[0] : null;
  const pic = first ? thumb(plan.spots.map((s) => first.pos[s.id] || { x: 0, y: plan.stage.depth / 2 }), plan.spots.map((s) => s.color), { w: 132, h: 80, r: 5, stage: plan.stage }) : `<i aria-hidden="true">${ic('people', 'solo')}</i>`;
  const meta = plan ? `${plan.spots.length} ${plan.spots.length === 1 ? 'dancer' : 'dancers'} · ${plan.scenes.length} ${plan.scenes.length === 1 ? 'formation' : 'formations'}` : 'Plan who stands where, count by count';
  return `<div class="video-list formations-list"><div class="video-item"><a class="video-row" href="/app/p/${projectId}/formations" data-link>
    <span class="video-thumb fm-row-thumb">${pic}</span>
    <span class="video-copy"><b>Formations</b><small>${meta}</small></span>
    <span class="chev">${ic('right', 'solo')}</span></a></div></div>`;
}

export async function renderFormations(projectId) {
  const { view, setCrumbs } = ctx;
  const p = await loadProject(projectId);
  const base = `/app/p/${projectId}`;
  setCrumbs([['Projects', '/app/projects'], [p.project.title, base], ['Formations']]);
  if (!schema.formations) {
    view.innerHTML = `<section class="page"><div class="empty"><div class="empty-icon">${ic('people', 'solo')}</div><h2>Formations are almost here</h2><p>This part of dancerly is still being switched on. Try again in a little while.</p><a class="btn" href="${base}" data-link>Back to the project</a></div></section>`;
    return null;
  }
  const [choreo, row] = await Promise.all([loadChoreo(p.project), loadPlan(projectId)]);
  const canEdit = canEditFormations(p);
  const me = p.me;
  const names = Object.fromEntries(p.members.map((m) => [m.user_id, m.name]));

  // Counts and sections come from the choreo video, as set in Practice.
  const has = (v) => v !== null && v !== undefined;
  const counts = !choreo ? null : choreo.kind === 'file'
    ? (choreo.video.bpm && has(choreo.take.count_start) ? { bpm: Number(choreo.video.bpm), start: Number(choreo.take.count_start) } : null)
    : (p.project.choreo_bpm && has(p.project.choreo_count_start) ? { bpm: Number(p.project.choreo_bpm), start: Number(p.project.choreo_count_start) } : null);
  let sections = [];
  if (choreo) {
    const videoId = choreo.kind === 'file' ? choreo.video.id : null;
    const { data } = await sb.from('count_sheet_rows').select(`section, video_id, t_start${schema.sectionEnd ? ', t_end' : ''}`).eq('project_id', projectId);
    sections = (data || []).filter((r) => r.t_start !== null && (videoId ? r.video_id === videoId : !r.video_id))
      .map((r) => ({ name: r.section || 'Section', start: Number(r.t_start), end: has(r.t_end) ? Number(r.t_end) : null }))
      .sort((a, b) => a.start - b.start)
      .map((s, i, list) => ({ ...s, end: s.end ?? list[i + 1]?.start ?? null }));
  }

  if (!row) return renderStart({ p, projectId, canEdit, choreo });

  // ---------- State ----------
  let plan = { stage: row.stage, spots: row.spots, scenes: row.scenes };
  let version = row.version;
  let selId = sortScenes(plan.scenes)[0]?.id || null;
  let selSpot = null;
  let past = [], future = [];
  let dragging = false;
  let dirty = false;
  let saving = null;
  let saveTimer = 0;
  let side = canEdit ? 'formation' : 'dancers';
  let stageView = read(VIEW_KEY, canEdit ? 'audience' : 'dancer') === 'dancer' ? 'dancer' : 'audience';
  let showVideo = Boolean(choreo) && read(VIDEO_KEY, matchMedia('(min-width: 901px)').matches ? '1' : '0') === '1';
  const cleanups = [];
  const doc = () => ({ ...plan, counts, sections });

  view.innerHTML = `<section class="review formations">
    <header class="review-head">
      <div><p class="practice-eyebrow"><span class="choreo-badge fm-badge">Formations</span><span class="muted">${esc(p.project.title)}${choreo ? ` · ${esc(choreoTitle(choreo))}` : ''}</span></p>
        <h1>Formations</h1></div>
      <div class="practice-actions">
        <span class="fm-status muted" data-status aria-live="polite"></span>
        <div class="seg small fm-view-seg" role="group" aria-label="Look at the stage from">
          <button type="button" data-view="audience" aria-selected="${stageView === 'audience'}" title="The audience at the bottom, as you see it from the front">Audience view</button>
          <button type="button" data-view="dancer" aria-selected="${stageView === 'dancer'}" title="Turned around: left and right as the dancers have them on stage">Dancer view</button>
        </div>
        ${choreo ? `<a class="btn small fm-to-practice" href="${base}/practice" data-link aria-label="Practice">${ic('loop')}<span>Practice</span></a>` : ''}
      </div>
    </header>
    <div class="review-layout fm-layout">
      <div class="player-col fm-col">
        <div class="fm-view${showVideo ? ' has-video' : ''}" data-fm-view>
          ${choreo ? `<div class="player fm-video" data-video-box ${showVideo ? '' : 'hidden'}><div class="practice-media" data-media></div></div>` : ''}
          <div class="fm-stage-box" data-stage><p class="fm-hint" data-hint aria-live="polite"></p><p class="fm-memo" data-memo hidden></p></div>
        </div>
        <div class="controls fm-controls">
          <button type="button" class="fm-play" data-play aria-label="Play (Space)">${ic('play', 'solo')}</button>
          <span class="fm-time"><b data-now>00:00</b><span class="muted" data-len></span><em data-count></em></span>
          ${choreo ? `<button type="button" class="toggle-btn" data-video-toggle aria-pressed="${showVideo}" title="Show the choreo video">${ic('video')}<span class="wide-only">Video</span></button>` : ''}
          <span class="spacer"></span>
          ${canEdit ? `<span class="fm-edit-group">
            <button type="button" data-shift="-1" class="fm-shift"><span data-shift-label>−½</span></button>
            <button type="button" data-shift="1" class="fm-shift"><span data-shift-label>+½</span></button>
            <button type="button" data-delete aria-label="Delete this formation" title="Delete this formation">${ic('trash', 'solo')}</button>
            <button type="button" data-undo aria-label="Undo" title="Undo (Ctrl+Z)">${ic('undo', 'solo')}</button>
            <button type="button" data-redo class="fm-redo" aria-label="Redo" title="Redo (Ctrl+Shift+Z)">${ic('undo', 'solo')}</button>
            <button type="button" class="btn small primary fm-add" data-add>${ic('plus')}<span>Formation</span></button>
          </span>` : ''}
        </div>
        <div class="fm-timeline" data-timeline></div>
      </div>
      <aside class="notes-col fm-side">
        <div class="seg small dark fm-side-tabs" role="tablist" aria-label="Tools" ${canEdit ? '' : 'hidden'}>
          ${canEdit ? '<button type="button" role="tab" data-side="formation">Formation</button>' : ''}
          <button type="button" role="tab" data-side="dancers">Dancers</button>
          ${canEdit ? '<button type="button" role="tab" data-side="stage">Stage</button>' : ''}
        </div>
        <div class="fm-panel" data-panel></div>
      </aside>
    </div>
  </section>`;

  // ---------- Saving and history ----------
  const status = (t) => { const n = $('[data-status]'); if (n) n.textContent = t; };
  const snapshot = () => JSON.stringify(plan);
  const restore = (s) => { plan = JSON.parse(s); if (!plan.scenes.some((x) => x.id === selId)) selId = sortScenes(plan.scenes)[0]?.id; };
  const checkpoint = () => { past.push(snapshot()); if (past.length > 100) past.shift(); future = []; };
  async function persist() {
    if (saving) { await saving; if (!dirty) return; }
    dirty = false;
    const body = { stage: plan.stage, spots: plan.spots, scenes: plan.scenes, version: version + 1 };
    saving = sb.from('formation_plans').update(body).eq('project_id', projectId).eq('version', version).select('version');
    const { data, error } = await saving;
    saving = null;
    if (error) { dirty = true; status('Not saved'); toast(friendlyError(error), 'error'); return; }
    if (!data?.length) {
      // Someone else saved first: show theirs rather than write over it.
      const latest = await loadPlan(projectId);
      if (latest) { plan = { stage: latest.stage, spots: latest.spots, scenes: latest.scenes }; version = latest.version; past = []; future = []; restore(snapshot()); }
      status('Saved');
      toast('Someone else changed the formations just now. You’re seeing their version.');
      stage.set({ stage: plan.stage, spots: plan.spots });
      relayout(); paintAll();
      return;
    }
    version = data[0].version;
    status(dirty ? 'Saving…' : 'Saved');
    // The team hears about it once, a few minutes after the last change (or on leaving), not on every save.
    toTell = true;
    clearTimeout(tellTimer);
    tellTimer = setTimeout(tellTeam, 3 * 60e3);
    if (dirty) persist();
  }
  let toTell = false;
  let tellTimer = 0;
  async function tellTeam() {
    clearTimeout(tellTimer);
    if (!toTell || !schema.formationMedia) return;
    for (let i = 0; i < 3 && (saving || dirty); i += 1) { if (saving) await saving; else { clearTimeout(saveTimer); await persist(); } }
    if (dirty) return; // not saved: nothing new to tell yet
    toTell = false;
    sb.rpc('notify_formations_changed', { p_project: projectId }).then(() => {}, () => {});
  }
  function changed({ layout = false } = {}) {
    dirty = true;
    status('Saving…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 700);
    paintControls();
    if (layout) relayout(); else tl.refresh(doc(), selId);
    paintStage();
  }
  const undo = () => { if (!past.length) return; future.push(snapshot()); restore(past.pop()); stage.set({ stage: plan.stage, spots: plan.spots }); changed({ layout: true }); paintPanel(); };
  const redo = () => { if (!future.length) return; past.push(snapshot()); restore(future.pop()); stage.set({ stage: plan.stage, spots: plan.spots }); changed({ layout: true }); paintPanel(); };

  // ---------- The clock: the choreo video when there is one, a timer otherwise ----------
  let player = null;
  let internal = 0, playing = false, last = 0, frame = 0;
  const length = () => planLength(plan.scenes, player?.duration || 0);
  const now = () => (player ? player.time : internal);
  const isPlaying = () => (player ? !player.paused : playing);
  const tick = (ts) => {
    if (!player && playing) {
      internal += (ts - last) / 1000; last = ts;
      if (internal >= length()) { internal = length(); playing = false; }
    }
    onTime();
    if (isPlaying()) frame = requestAnimationFrame(tick);
  };
  const loop = () => { cancelAnimationFrame(frame); frame = requestAnimationFrame(tick); };
  const play = () => {
    if (player) { player.play(); } else { if (internal >= length() - 0.05) internal = 0; playing = true; last = performance.now(); }
    loop();
    paintControls();
  };
  const pause = () => { if (player) player.pause(); playing = false; cancelAnimationFrame(frame); onTime(); };
  const toggle = () => (isPlaying() ? pause() : play());
  const seek = (t) => {
    const v = Math.max(0, t);
    if (player) player.seek(v); else internal = v;
    onTime(v);
  };
  cleanups.push(() => { cancelAnimationFrame(frame); player?.destroy(); });

  if (choreo) {
    try {
      const media = $('[data-media]');
      player = choreo.kind === 'file' ? filePlayer(media, await takeUrl(choreo.take.storage_path)) : youtubePlayer(media, choreo.id, () => {
        media.innerHTML = '<div class="practice-error"><p>The choreo video can’t play here. The formations still do.</p></div>';
      });
      player.on(() => { if (isPlaying()) loop(); paintControls(); });
      player.ready.then(() => { relayout(); paintControls(); });
    } catch { player = null; }
  }

  // ---------- Stage and timeline ----------
  const stage = createStage($('[data-stage]'), {
    editable: canEdit,
    onSelect: (id) => { selSpot = id; if (id) editHere(); paintStage(); paintPanel(); },
    onMove: (id, pt) => {
      if (!dragging) { checkpoint(); dragging = true; }
      const s = editHere();
      if (!s) return;
      s.pos[id] = pt;
      paintStage();
    },
    onMoveEnd: () => { dragging = false; changed(); }
  });
  stage.set({ stage: plan.stage, spots: plan.spots, names, me, view: stageView });

  let tl = null;
  function relayout() {
    if (!tl) {
      tl = createTimeline($('[data-timeline]'), {
        editable: canEdit,
        onScrub: (t) => { if (isPlaying()) pause(); seek(t); },
        onPick: (id) => { const s = plan.scenes.find((x) => x.id === id); selId = id; seek(s.at); tl.refresh(doc(), selId); paintPanel(); },
        onResize: (id, hold) => { if (!dragging) { checkpoint(); dragging = true; } plan.scenes = resizeScene(plan.scenes, id, hold); tl.refresh(doc(), selId); paintStage(); },
        onResizeEnd: () => { dragging = false; changed({ layout: true }); }
      });
    }
    tl.layout(doc(), length(), selId);
    tl.setTime(now());
  }
  const ro = new ResizeObserver(() => tl && relayout());
  ro.observe($('[data-timeline]'));
  cleanups.push(() => ro.disconnect());

  const selected = () => plan.scenes.find((s) => s.id === selId) || null;
  const inHold = (s, t) => s && t >= s.at - 0.001 && t <= sceneEnd(s) + 0.001;
  // Changes always land on a formation: between two, the playhead jumps to the one being changed.
  function editHere() {
    const s = selected();
    if (!s) return null;
    if (!inHold(s, now())) seek(s.at);
    return s;
  }

  function paintStage() {
    const t = now();
    const s = selected();
    const holding = !isPlaying() && inHold(s, t);
    const pos = holding ? s.pos : positionsAt(plan.scenes, plan.spots, t);
    const list = sortScenes(plan.scenes);
    const prev = holding && canEdit ? list[list.findIndex((x) => x.id === s.id) - 1] : null;
    const crowd = holding && canEdit ? crowded(s.pos) : new Set();
    // Someone watching their own spot: an arrow to where they go next, when it's coming up.
    const mine = !canEdit && me ? plan.spots.find((x) => x.member_id === me) : null;
    const move = mine ? nextMove(plan.scenes, mine.id, t) : null;
    const soon = move && move.leaveAt - t <= (beat(counts) ? beat(counts) * 8 : 6) ? move : null;
    stage.render(pos, { selectedId: selSpot, crowd, ghost: prev ? prev.pos : null, next: soon });
    paintHint(holding, crowd.size, move);
    // The formation's notes, under the stage, for everyone (the one being edited, or the one playing).
    const shown = holding || !isPlaying() ? s : sceneAt(plan.scenes, t);
    const memo = $('[data-memo]');
    const note = (shown?.note || '').trim();
    if (memo.textContent !== note) memo.textContent = note;
    memo.hidden = !note;
  }
  function paintHint(holding, close, move = null) {
    const hint = $('[data-hint]');
    const list = sortScenes(plan.scenes);
    const n = list.findIndex((x) => x.id === selId) + 1;
    const spot = plan.spots.find((x) => x.id === selSpot);
    const mine = plan.spots.find((x) => x.member_id === me);
    hint.classList.toggle('warn', close > 0);
    let text = '';
    const t = now();
    if (!canEdit && mine && move) text = `You’re number ${mine.number}. Next ${untilWords(t, move.leaveAt, counts)}: ${moveWords(move.from, move.to)}.`;
    else if (isPlaying()) text = '';
    else if (!canEdit) text = mine ? `You’re number ${mine.number}. ${stageView === 'dancer' ? 'Left and right are as you face the audience.' : 'Switch to Dancer view to see it as you face the audience.'}` : 'Tap Play to watch the formations move.';
    else if (list.length === 1) text = 'Add a second formation to watch everyone move.';
    else if (!holding) text = `On the way to formation ${Math.min(list.length, n + 1)}. Tap a dancer to change formation ${n}.`;
    else if (close) text = `${close} dancers are standing too close to each other.`;
    else if (spot) text = `${spotLabel(spot, names)} is picked. Drag, or use the arrows.`;
    else text = n > 1 ? `Formation ${n}. Faint dots show formation ${n - 1}.` : `Formation ${n}. Drag dancers, or pick a shape.`;
    hint.textContent = text;
  }

  function paintControls() {
    const t = now();
    $('[data-now]').textContent = clock(t);
    $('[data-len]').textContent = ` / ${clock(length())}`;
    const c = countLabel(t, counts);
    $('[data-count]').textContent = c ? `Count ${c}` : '';
    const btn = $('[data-play]');
    btn.innerHTML = ic(isPlaying() ? 'pause' : 'play', 'solo');
    btn.setAttribute('aria-label', isPlaying() ? 'Pause (Space)' : 'Play (Space)');
    if (!canEdit) return;
    const byCount = Boolean(beat(counts));
    $$('[data-shift]').forEach((b) => {
      const earlier = b.dataset.shift === '-1';
      b.querySelector('[data-shift-label]').textContent = byCount ? (earlier ? '−½' : '+½') : (earlier ? '−0.5' : '+0.5');
      const what = `Start this formation ${byCount ? 'half a count' : 'half a second'} ${earlier ? 'earlier' : 'later'}`;
      b.setAttribute('aria-label', what); b.title = what;
    });
    $('[data-undo]').disabled = !past.length;
    $('[data-redo]').disabled = !future.length;
    $('[data-delete]').disabled = plan.scenes.length < 2;
  }

  let lastSel = selId;
  function onTime(at = now()) {
    if (!dragging) {
      const s = sceneAt(plan.scenes, at);
      if (s && s.id !== selId && (isPlaying() || !inHold(selected(), at))) selId = s.id;
    }
    if (selId !== lastSel) { lastSel = selId; tl?.refresh(doc(), selId); if (side === 'formation') paintPanel(); }
    tl?.setTime(at);
    paintStage();
    paintControls();
  }
  function paintAll() { paintStage(); paintControls(); paintPanel(); }

  // ---------- Controls ----------
  $('.formations').addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.matches('[data-play]')) toggle();
    else if (b.matches('[data-undo]')) undo();
    else if (b.matches('[data-redo]')) redo();
    else if (b.matches('[data-add]')) addFormation();
    else if (b.matches('[data-delete]')) removeFormation();
    else if (b.matches('[data-shift]')) shift(Number(b.dataset.shift));
    else if (b.matches('[data-view]')) {
      stageView = b.dataset.view;
      save(VIEW_KEY, stageView);
      $$('[data-view]').forEach((x) => x.setAttribute('aria-selected', String(x.dataset.view === stageView)));
      stage.set({ view: stageView });
      paintStage();
    } else if (b.matches('[data-video-toggle]')) {
      showVideo = !showVideo;
      save(VIDEO_KEY, showVideo ? '1' : '0');
      b.setAttribute('aria-pressed', String(showVideo));
      $('[data-video-box]').hidden = !showVideo;
      $('[data-fm-view]').classList.toggle('has-video', showVideo);
    } else if (b.matches('[data-side]')) { side = b.dataset.side; paintPanel(); }
  });

  function addFormation() {
    checkpoint();
    const list = sortScenes(plan.scenes);
    const cur = selected() || list[list.length - 1];
    const b = beat(counts);
    const move = b ? b * 4 : 1.5, hold = b ? b * 4 : 2;
    const t = now();
    const lastScene = list[list.length - 1];
    // After the last formation, a new one goes where the playhead is (if there's room); otherwise right after this one.
    const at = cur === lastScene && t > sceneEnd(lastScene) + 0.5 ? snapTime(t, counts) : snapTime(sceneEnd(cur) + move, counts);
    const pos = clone(positionsAt(plan.scenes, plan.spots, sceneEnd(cur)));
    for (const k of Object.keys(pos)) delete pos[k].moving;
    const s = { id: uid(), at, hold, label: '', pos };
    const need = at + hold + 0.1;
    const after = list.filter((x) => x.at > cur.at);
    const push = after.length && after[0].at < need ? need - after[0].at + move : 0;
    plan.scenes = [...plan.scenes.map((x) => (push && x.at > cur.at ? { ...x, at: x.at + push } : x)), s];
    selId = s.id;
    seek(at);
    changed({ layout: true });
    paintPanel();
    if (plan.scenes.length === 2) toast('Press Play to watch everyone move.');
    track('formation_added', { count: plan.scenes.length });
  }
  function removeFormation() {
    if (plan.scenes.length < 2) return;
    checkpoint();
    const list = sortScenes(plan.scenes);
    const i = list.findIndex((x) => x.id === selId);
    plan.scenes = plan.scenes.filter((x) => x.id !== selId);
    const next = sortScenes(plan.scenes)[Math.max(0, i - 1)];
    selId = next.id;
    seek(next.at);
    changed({ layout: true });
    toast('Formation deleted.', 'info', { label: 'Undo', run: undo });
  }
  function shift(dir) {
    const s = selected();
    if (!s) return;
    checkpoint();
    plan.scenes = moveScene(plan.scenes, s.id, s.at + dir * step(counts));
    seek(plan.scenes.find((x) => x.id === s.id).at);
    changed({ layout: true });
  }

  const onKey = (ev) => {
    if (ev.target.closest('input, textarea, select, [contenteditable], dialog')) return;
    if (canEdit && (ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') { ev.preventDefault(); if (ev.shiftKey) redo(); else undo(); }
    else if (ev.key === ' ' && !ev.target.closest('.fm-dot, button, a')) { ev.preventDefault(); toggle(); }
  };
  document.addEventListener('keydown', onKey);
  cleanups.push(() => document.removeEventListener('keydown', onKey));

  // ---------- Side panel ----------
  function paintPanel() {
    $$('[data-side]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.side === side)));
    const panel = $('[data-panel]');
    if (side === 'formation' && canEdit) return paintFormation(panel);
    if (side === 'stage' && canEdit) return paintStageTab(panel);
    return paintDancers(panel);
  }

  function paintFormation(panel) {
    const s = selected();
    const list = sortScenes(plan.scenes);
    const n = list.findIndex((x) => x.id === s?.id) + 1;
    const who = plan.spots.find((d) => d.id === selSpot);
    const active = document.activeElement;
    const typing = active?.matches?.('[data-scene-label], [data-scene-note]') ? { sel: active.matches('[data-scene-note]') ? '[data-scene-note]' : '[data-scene-label]', at: active.selectionStart } : null;
    panel.innerHTML = `
      <div class="fm-side-head"><h2>Formation ${n} <span class="muted">of ${list.length}</span></h2><span class="muted">${s ? (countLabel(s.at, counts) ? `Count ${countLabel(s.at, counts)}` : clock(s.at)) : ''}</span></div>
      <label class="fm-field"><span>Name <small>optional</small></span><input data-scene-label maxlength="40" placeholder="${esc(sectionName(s) || 'Intro, Chorus 1…')}" value="${esc(s?.label || '')}" /></label>
      <label class="fm-field"><span>Notes for the team <small>optional</small></span><textarea data-scene-note rows="3" maxlength="280" placeholder="Who passes in front, where to look, what to watch for">${esc(s?.note || '')}</textarea><small class="muted">Everyone sees this with the formation, here and in Practice.</small></label>
      <div class="fm-field"><span>Shapes</span><div class="fm-presets" role="group" aria-label="Shapes">${PRESETS.map((x) => `<button type="button" class="fm-preset" data-preset="${x.id}">${thumb(presetPoints(x.id, plan.spots.length), plan.spots.map((d) => d.color), { w: 56, h: 28, r: 2.4 })}<span>${x.name}</span></button>`).join('')}</div></div>
      <div class="fm-field"><span>Move ${who ? esc(spotLabel(who, names)) : 'everyone'}</span>
        <div class="fm-nudge" role="group" aria-label="Move ${who ? esc(spotLabel(who, names)) : 'everyone'} half a step">
          <button type="button" data-nudge="0,1" aria-label="Back, away from the audience">${ic('up', 'solo')}</button>
          <button type="button" data-nudge="-1,0" aria-label="To stage right">${ic('back', 'solo')}</button>
          <button type="button" data-nudge="0,-1" aria-label="Front, toward the audience">${ic('down', 'solo')}</button>
          <button type="button" data-nudge="1,0" aria-label="To stage left">${ic('right', 'solo')}</button>
        </div>
        <small>${who ? `<button type="button" class="link-btn" data-unpick>Move everyone instead</button>` : 'Pick a dancer on the stage to move just them.'}</small></div>
      <button type="button" class="link-btn fm-flip" data-flip>${ic('mirror')}Flip this formation left to right</button>`;
    if (typing) { const f = $(typing.sel, panel); f.focus(); try { f.setSelectionRange(typing.at, typing.at); } catch {} }
  }
  // A formation with no name of its own is called by the section it's in, if Practice has one there.
  function sectionName(s) {
    if (!s) return '';
    return sections.find((x) => s.at >= x.start - 0.01 && (x.end === null || s.at < x.end))?.name || '';
  }

  function paintDancers(panel) {
    const linked = new Set(plan.spots.map((s) => s.member_id).filter(Boolean));
    const unplaced = p.members.filter((m) => !linked.has(m.user_id));
    panel.innerHTML = `
      <div class="fm-side-head"><h2>Dancers <span class="muted">${plan.spots.length}</span></h2>${canEdit ? `<button type="button" class="btn small" data-add-spot ${plan.spots.length >= MAX_SPOTS ? 'disabled' : ''}>${ic('plus')}Add</button>` : ''}</div>
      ${canEdit ? '<p class="muted fm-side-note">Give each spot to someone in the project, or a name. An open spot shows as a dashed circle.</p>' : ''}
      <ul class="fm-spots">${plan.spots.map((s) => {
        const mine = s.member_id === me;
        if (!canEdit) return `<li class="${mine ? 'mine' : ''}"><span class="fm-swatch${!s.member_id && !s.name ? ' open' : ''}" style="--c:${s.color}">${s.number}</span><span class="fm-spot-name">${esc(spotLabel(s, names))}${mine ? ' <b>(you)</b>' : ''}</span></li>`;
        return `<li data-spot="${s.id}">
          <button type="button" class="fm-swatch${!s.member_id && !s.name ? ' open' : ''}" style="--c:${s.color}" data-color aria-label="Change the color of number ${s.number}" title="Change color">${s.number}</button>
          <select data-member aria-label="Who dances number ${s.number}">
            <option value="">${s.member_id ? 'Not in the project' : 'Open spot'}</option>
            ${p.members.map((m) => `<option value="${m.user_id}" ${m.user_id === s.member_id ? 'selected' : ''} ${linked.has(m.user_id) && m.user_id !== s.member_id ? 'disabled' : ''}>${esc(m.name)}${m.user_id === me ? ' (you)' : ''}</option>`).join('')}
          </select>
          ${s.member_id ? '' : `<input data-spot-name maxlength="30" placeholder="Name (optional)" value="${esc(s.name || '')}" aria-label="Name for number ${s.number}" />`}
          <button type="button" class="icon-btn" data-remove-spot aria-label="Remove number ${s.number}" title="Remove" ${plan.spots.length < 2 ? 'disabled' : ''}>${ic('x', 'solo')}</button>
        </li>`;
      }).join('')}</ul>
      ${canEdit && unplaced.length ? `<p class="muted fm-side-note">${unplaced.length === 1 ? `${esc(unplaced[0].name)} doesn’t have a spot yet.` : `${unplaced.length} people in the project don’t have a spot yet.`} Pick them above, or add a spot.</p>` : ''}
      ${!canEdit ? `<p class="muted fm-side-note">${p.project.members_edit_formations ? '' : 'The project owner sets the formations.'}</p>` : ''}`;
  }

  function paintStageTab(panel) {
    const widths = [6, 8, 10, 12, 16], depths = [4, 5, 6, 8, 10];
    panel.innerHTML = `
      <div class="fm-side-head"><h2>Stage</h2></div>
      <p class="muted fm-side-note">Match the floor you’ll dance on. One square is a step; dancers keep their places in proportion.</p>
      <label class="fm-field"><span>Width</span><select data-width>${widths.map((w) => `<option value="${w}" ${w === plan.stage.half * 2 ? 'selected' : ''}>${w} steps</option>`).join('')}</select></label>
      <label class="fm-field"><span>Depth</span><select data-depth>${depths.map((d) => `<option value="${d}" ${d === plan.stage.depth ? 'selected' : ''}>${d} steps</option>`).join('')}</select></label>
      ${p.isOwner ? `<p class="muted fm-side-note">${p.project.members_edit_formations ? 'Everyone in the project can change the formations.' : 'Only you can change the formations.'} <a href="${base}/settings" data-link>Change in Settings</a></p>` : ''}`;
  }

  const panel = $('[data-panel]');
  panel.addEventListener('click', (ev) => {
    const b = ev.target.closest('button');
    if (!b || !canEdit) return;
    if (b.matches('[data-preset]')) {
      const s = editHere();
      if (!s) return;
      checkpoint();
      s.pos = applyPreset(b.dataset.preset, plan.spots, s.pos, plan.stage);
      changed();
      track('formation_preset', { preset: b.dataset.preset });
    } else if (b.matches('[data-nudge]')) {
      const s = editHere();
      if (!s) return;
      let [dx, dy] = b.dataset.nudge.split(',').map(Number);
      // The arrows move dots the way they look on screen, whichever way the stage is turned.
      if (stageView === 'dancer') { dx = -dx; dy = -dy; }
      const ids = selSpot ? [selSpot] : Object.keys(s.pos);
      const { half, depth } = plan.stage;
      const ok = ids.every((k) => { const q = s.pos[k]; const x = q.x + dx * 0.5, y = q.y + dy * 0.5; return x >= -half + 0.25 && x <= half - 0.25 && y >= 0.25 && y <= depth - 0.25; });
      if (!ok) { toast('That would step off the stage.'); return; }
      checkpoint();
      for (const k of ids) s.pos[k] = { x: s.pos[k].x + dx * 0.5, y: s.pos[k].y + dy * 0.5 };
      changed();
    } else if (b.matches('[data-unpick]')) { selSpot = null; paintStage(); paintPanel(); }
    else if (b.matches('[data-flip]')) {
      const s = editHere();
      if (!s) return;
      checkpoint();
      for (const k of Object.keys(s.pos)) s.pos[k] = { ...s.pos[k], x: -s.pos[k].x };
      changed();
    } else if (b.matches('[data-add-spot]')) addSpot();
    else if (b.matches('[data-remove-spot]')) removeSpot(b.closest('[data-spot]').dataset.spot);
    else if (b.matches('[data-color]')) {
      const s = plan.spots.find((x) => x.id === b.closest('[data-spot]').dataset.spot);
      checkpoint();
      s.color = PALETTE[(PALETTE.indexOf(s.color) + 1) % PALETTE.length];
      stage.set({ spots: plan.spots });
      changed(); paintPanel();
    }
  });
  // Typing is one undo step: the state before the first keystroke is kept.
  let typedFrom = null;
  panel.addEventListener('focusin', (ev) => { if (ev.target.matches('[data-scene-label], [data-scene-note], [data-spot-name]')) typedFrom = snapshot(); });
  panel.addEventListener('input', (ev) => {
    const t = ev.target;
    if (!canEdit || !t.matches('[data-scene-label], [data-scene-note], [data-spot-name]')) return;
    if (typedFrom) { past.push(typedFrom); future = []; typedFrom = null; }
    if (t.matches('[data-scene-label]')) { const s = selected(); if (s) s.label = t.value; }
    else if (t.matches('[data-scene-note]')) { const s = selected(); if (s) s.note = t.value.slice(0, 280); }
    else { const s = plan.spots.find((x) => x.id === t.closest('[data-spot]').dataset.spot); s.name = t.value; stage.set({ spots: plan.spots }); }
    changed();
  });
  panel.addEventListener('change', (ev) => {
    const t = ev.target;
    if (!canEdit) return;
    if (t.matches('[data-member]')) {
      const s = plan.spots.find((x) => x.id === t.closest('[data-spot]').dataset.spot);
      checkpoint();
      s.member_id = t.value || null;
      if (s.member_id) s.name = '';
      stage.set({ spots: plan.spots });
      changed(); paintPanel();
    } else if (t.matches('[data-width], [data-depth]')) {
      checkpoint();
      const next = { half: Number($('[data-width]', panel).value) / 2, depth: Number($('[data-depth]', panel).value) };
      plan = resizeStage(plan, next);
      stage.set({ stage: plan.stage });
      changed({ layout: true });
    }
  });

  function addSpot() {
    if (plan.spots.length >= MAX_SPOTS) return;
    checkpoint();
    const number = Math.max(0, ...plan.spots.map((x) => x.number)) + 1;
    const linked = new Set(plan.spots.map((s) => s.member_id).filter(Boolean));
    const next = p.members.find((m) => !linked.has(m.user_id));
    const spot = { id: uid(), number, color: PALETTE[(number - 1) % PALETTE.length], member_id: next?.user_id || null, name: '' };
    plan.spots = [...plan.spots, spot];
    // A free place near the front center in every formation.
    for (const s of plan.scenes) {
      const taken = Object.values(s.pos);
      let place = { x: 0, y: 0.75 };
      search: for (let r = 0; r < 20; r += 1) for (const dx of [0, -0.5, 0.5, -1, 1, -1.5, 1.5, -2, 2, -2.5, 2.5, -3, 3]) {
        const c = { x: dx, y: 0.75 + r * 0.5 };
        if (c.y > plan.stage.depth - 0.25) break search;
        if (Math.abs(c.x) > plan.stage.half - 0.25) continue;
        if (taken.every((q) => Math.hypot(q.x - c.x, q.y - c.y) >= 0.6)) { place = c; break search; }
      }
      s.pos[spot.id] = place;
    }
    stage.set({ spots: plan.spots });
    changed({ layout: true });
    paintPanel();
  }
  function removeSpot(id) {
    if (plan.spots.length < 2) return;
    checkpoint();
    plan.spots = plan.spots.filter((s) => s.id !== id).map((s, i) => ({ ...s, number: i + 1 }));
    for (const s of plan.scenes) delete s.pos[id];
    if (selSpot === id) selSpot = null;
    stage.set({ spots: plan.spots });
    changed({ layout: true });
    paintPanel();
  }

  // ---------- Live: someone else's saves show up here ----------
  const channel = sb.channel(`formations:${projectId}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'formation_plans', filter: `project_id=eq.${projectId}` }, ({ new: next }) => {
      if (!next || next.version <= version || dirty || saving || dragging) return;
      plan = { stage: next.stage, spots: next.spots, scenes: next.scenes };
      version = next.version;
      past = []; future = [];
      if (!plan.scenes.some((x) => x.id === selId)) selId = sortScenes(plan.scenes)[0]?.id;
      stage.set({ stage: plan.stage, spots: plan.spots });
      relayout(); paintAll();
    })
    .subscribe();
  cleanups.push(() => sb.removeChannel(channel));

  // Leaving with a change not yet saved: save it now.
  const flush = () => { if (dirty) { clearTimeout(saveTimer); persist(); } tellTeam(); };
  window.addEventListener('pagehide', flush);
  cleanups.push(() => { window.removeEventListener('pagehide', flush); flush(); });

  requestAnimationFrame(() => { relayout(); paintAll(); });
  status('');
  return () => cleanups.forEach((fn) => fn());
}

// No plan yet: how many dancers, then a line of them on stage (everyone in the project gets a spot).
function renderStart({ p, projectId, canEdit, choreo }) {
  const base = `/app/p/${projectId}`;
  const suggested = Math.max(2, Math.min(MAX_SPOTS, p.members.length));
  let count = suggested;
  ctx.view.innerHTML = `<section class="page fm-start">
    <div class="empty">
      <div class="fm-start-pic" aria-hidden="true">${thumb(presetPoints('v', 7), PALETTE, { w: 220, h: 110, r: 8 })}</div>
      <h2>Plan who stands where</h2>
      <p>${canEdit
        ? `Set each formation on a stage grid and watch everyone move between them${choreo ? ', in time with the choreo video' : ''}. Everyone in the project sees their own spot.`
        : 'When the project owner sets the formations, you’ll see where you stand in each one, in time with the choreo video.'}</p>
      ${canEdit ? `<div class="fm-start-count"><span>Dancers</span>
        <div class="fm-stepper"><button type="button" class="icon-btn" data-dec aria-label="Fewer dancers">−</button><output data-count aria-live="polite">${count}</output><button type="button" class="icon-btn" data-inc aria-label="More dancers">+</button></div>
        <small class="muted">${p.members.length > 1 ? `Everyone in the project gets a spot. You can change who’s where later.` : 'Invite your team any time: each spot can go to someone in the project.'}</small></div>
      <div class="empty-actions"><button type="button" class="btn primary" data-create>Start planning</button><a class="btn" href="${base}" data-link>Not now</a></div>`
      : `<div class="empty-actions"><a class="btn" href="${base}" data-link>Back to the project</a></div>`}
    </div></section>`;
  if (!canEdit) return null;
  const out = $('[data-count]');
  $('[data-dec]').addEventListener('click', () => { count = Math.max(1, count - 1); out.textContent = count; });
  $('[data-inc]').addEventListener('click', () => { count = Math.min(MAX_SPOTS, count + 1); out.textContent = count; });
  $('[data-create]').addEventListener('click', async (e) => {
    e.currentTarget.disabled = true;
    const plan = newPlan(p.members, count);
    const { error } = await sb.from('formation_plans').insert({ project_id: projectId, ...plan, version: 1 });
    if (error && !/duplicate key/i.test(error.message)) { e.currentTarget.disabled = false; toast(friendlyError(error), 'error'); return; }
    track('formations_started', { dancers: count, members: p.members.length, choreo: Boolean(choreo) });
    ctx.route();
  });
  return null;
}


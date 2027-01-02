// Formations: who stands where, formation by formation, on the same clock as the project's choreo video.
// One plan per project (formation_plans, migration 086). The owner edits it (everyone too, if the project allows it);
// everyone else watches it move, their own spot marked.
// The same surfaces as Practice and the video screen: a dark player column (choreo video, stage, controls, timeline)
// and a side panel with the tools.
import { sb, $, $$, esc, toast, friendlyError, schema, takeUrl, canShareLinks } from '../client.js';
import { ctx } from '../ctx.js';
import { ic } from '../icons.js';
import { track } from '../onboarding.js';
import { loadProject } from './project.js';
import { choreoTitle, filePlayer, youtubePlayer, youtubeId, wireGuestJoin } from './practice.js';
import { PRESETS, PALETTE, MAX_SPOTS, uid, applyPreset, presetPoints, positionsAt, sceneAt, sceneEnd, sortScenes, crowded, countLabel, beat, clock, clockFine, step, snapTime, moveScene, resizeScene, planLength, newPlan, resizeStage, spotLabel, nextMove, moveWords, untilWords } from '../formation-model.js';
import { createStage, thumb } from '../formation-stage.js';
import { createTimeline } from '../formation-timeline.js';
import { loadPlan } from '../formation-mini.js';
import { mediaOf, countsFor, uploadMusic, detectTempo, createFollower, MUSIC_TYPES } from '../formation-media.js';
import { tapTempo } from '../counts.js';
import { offsetByMusic } from '../compare.js';
import { posterFor } from '../thumbs.js';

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
  const pic = first ? thumb(plan.spots.map((s) => first.pos[s.id] || { x: 0, y: plan.stage.depth / 2 }), plan.spots.map((s) => s.color), { w: 132, h: 80, r: 7, stage: plan.stage, floor: true }) : `<i aria-hidden="true">${ic('people', 'solo')}</i>`;
  const meta = plan ? `${plan.spots.length} ${plan.spots.length === 1 ? 'dancer' : 'dancers'} · ${plan.scenes.length} ${plan.scenes.length === 1 ? 'formation' : 'formations'}` : 'Plan who stands where, count by count';
  return `<div class="video-list formations-list"><div class="video-item"><a class="video-row" href="/app/p/${projectId}/formations" data-link>
    <span class="video-thumb fm-row-thumb">${pic}</span>
    <span class="video-copy"><b>Formations</b><small>${meta}</small></span>
    <span class="chev">${ic('right', 'solo')}</span></a></div></div>`;
}

// guest: what a Formations link (/app/s/:token, migration 087) shows, from the shared-video function: this page,
// read-only, with the music and the video beside the stage.
export async function renderFormations(projectId, guest = null) {
  const { view, setCrumbs } = ctx;
  // The plan and the sections only need the project's id, and the choreo video its row: they load alongside the
  // project rather than after it.
  const early = guest || !schema.formations ? null : {
    plan: loadPlan(projectId),
    rows: Promise.resolve(sb.from('count_sheet_rows').select(`section, video_id, t_start${schema.sectionEnd ? ', t_end' : ''}`).eq('project_id', projectId))
  };
  if (early) { early.plan.catch(() => {}); early.rows.catch(() => {}); }
  const p = guest ? { project: { id: null, title: guest.project, is_sample: false, members_edit_formations: false }, members: [], me: null, isOwner: false } : await loadProject(projectId, { withChoreo: Boolean(early) });
  const base = guest ? null : `/app/p/${projectId}`;
  if (!guest) setCrumbs([['Projects', '/app/projects'], [p.project.title, base], ['Formations']]);
  if (!guest && !schema.formations) {
    view.innerHTML = `<section class="page"><div class="empty"><div class="empty-icon">${ic('people', 'solo')}</div><h2>Formations are almost here</h2><p>This part of dancerly is still being switched on. Try again in a little while.</p><a class="btn" href="${base}" data-link>Back to the project</a></div></section>`;
    return null;
  }
  const [choreo, row] = guest
    ? [guest.choreo ? (guest.choreo.kind === 'youtube' ? { kind: 'youtube', id: guest.choreo.id, title: guest.choreo.title || '' }
      : { kind: 'file', url: guest.choreo.url, video: { id: null, title: guest.choreo.title || 'Choreo video', bpm: guest.choreo.bpm }, take: { id: null, count_start: guest.choreo.count_start } }) : null,
    { ...guest.plan, media: { clock: guest.clock, music: guest.music, tempo: guest.tempo, ref: guest.ref }, version: 0 }]
    : await Promise.all([p.choreo, early.plan]);
  const canEdit = !guest && canEditFormations(p);
  const me = p.me;
  const names = guest ? (guest.names || {}) : Object.fromEntries(p.members.map((m) => [m.user_id, m.name]));
  const canShare = !guest && schema.shareLinks && schema.formationMedia && !p.project.is_sample && canShareLinks(p.project, p.isOwner);
  const signedIn = Boolean(ctx.state.session);

  // Counts and sections come from the choreo video, as set in Practice.
  const has = (v) => v !== null && v !== undefined;
  const choreoCounts = !choreo ? null : guest ? (guest.choreo.bpm && has(guest.choreo.count_start) ? { bpm: Number(guest.choreo.bpm), start: Number(guest.choreo.count_start) } : null)
    : choreo.kind === 'file'
      ? (choreo.video.bpm && has(choreo.take.count_start) ? { bpm: Number(choreo.video.bpm), start: Number(choreo.take.count_start) } : null)
      : (p.project.choreo_bpm && has(p.project.choreo_count_start) ? { bpm: Number(p.project.choreo_bpm), start: Number(p.project.choreo_count_start) } : null);
  let sections = [];
  if (guest) sections = (guest.sections || []).sort((a, b) => a.start - b.start).map((s, i, list) => ({ ...s, end: s.end ?? list[i + 1]?.start ?? null }));
  else if (choreo) {
    const videoId = choreo.kind === 'file' ? choreo.video.id : null;
    const { data } = await early.rows;
    sections = (data || []).filter((r) => r.t_start !== null && (videoId ? r.video_id === videoId : !r.video_id))
      .map((r) => ({ name: r.section || 'Section', start: Number(r.t_start), end: has(r.t_end) ? Number(r.t_end) : null }))
      .sort((a, b) => a.start - b.start)
      .map((s, i, list) => ({ ...s, end: s.end ?? list[i + 1]?.start ?? null }));
  }

  if (!row) return renderStart({ p, projectId, canEdit, choreo });

  // What the formations play to, and the video beside the stage (migration 087).
  let media = mediaOf(row.media, Boolean(choreo));
  let counts = countsFor(media, choreoCounts);
  const shownSections = () => (media.clock === 'choreo' ? sections : []);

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
  let stageView = read(VIEW_KEY, canEdit || !me ? 'audience' : 'dancer') === 'dancer' ? 'dancer' : 'audience';
  // The stage starts on its own (the video is a reference you open); after that, as you left it.
  let showVideo = read(VIDEO_KEY, '0') === '1';
  const hasVideo = () => media.ref.kind !== 'none';
  const cleanups = [];
  const doc = () => ({ ...plan, counts, sections: shownSections() });

  view.innerHTML = `${guest ? `<div class="guest-bar practice-guest-bar"><a class="guest-brand" href="/?ref=formations-share" aria-label="dancerly home"><img class="brand-logo" src="/logo-wordmark.png" alt="dancerly" width="542" height="128" /></a><span class="spacer"></span><a class="btn small ghost" href="${signedIn ? '/app' : '/?ref=formations-share'}">${signedIn ? 'Open dancerly' : 'What’s dancerly?'}</a></div>` : ''}
  <section class="review formations${guest ? ' is-guest-practice' : ''}">
    <header class="review-head">
      <div><p class="practice-eyebrow"><span class="choreo-badge fm-badge">Formations</span><span class="muted" data-eyebrow>${guest ? `Shared with you · ${esc(p.project.title)}` : esc(p.project.title)}</span></p>
        <h1>Formations</h1></div>
      <div class="practice-actions">
        <span class="fm-status muted" data-status aria-live="polite"></span>
        <div class="seg small fm-view-seg" role="group" aria-label="Look at the stage from">
          <button type="button" data-view="audience" aria-selected="${stageView === 'audience'}" title="The audience at the bottom, as you see it from the front">Audience view</button>
          <button type="button" data-view="dancer" aria-selected="${stageView === 'dancer'}" title="Turned around: left and right as the dancers have them on stage">Dancer view</button>
        </div>
        ${choreo && !guest ? `<a class="btn small fm-to-practice" href="${base}/practice" data-link aria-label="Practice">${ic('loop')}<span>Practice</span></a>` : ''}
        ${guest ? '' : `<button type="button" class="btn small fm-export" data-export aria-label="Export as a video" title="Export as a video">${ic('download')}<span>Export</span></button>`}
        ${canShare ? `<button type="button" class="btn small" data-share aria-label="Share">${ic('share')}<span class="wide-only">Share</span></button>` : ''}
      </div>
    </header>
    <div class="review-layout fm-layout">
      <div class="player-col fm-col">
        <div class="fm-view${showVideo ? ' has-video' : ''}" data-fm-view>
          <div class="player fm-video" data-video-box hidden><div class="practice-media" data-media></div></div>
          <div class="fm-clock-host" data-clock aria-hidden="true"></div>
          <div class="fm-stage-box" data-stage><p class="fm-hint" data-hint aria-live="polite"></p><p class="fm-memo" data-memo hidden></p></div>
        </div>
        <div class="controls fm-controls">
          <button type="button" class="fm-play" data-play aria-label="Play (Space)">${ic('play', 'solo')}</button>
          <span class="fm-time"><b data-now>00:00</b><span class="muted" data-len></span><em data-count></em></span>
          <button type="button" class="toggle-btn" data-video-toggle aria-pressed="false" title="Show the video beside the stage" hidden>${ic('video')}<span class="wide-only">Video</span></button>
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
          ${canEdit && schema.formationMedia ? '<button type="button" role="tab" data-side="media">Music</button>' : ''}
        </div>
        ${guest ? '<div class="guest-join" data-guest-join></div>' : ''}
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
    const body = { stage: plan.stage, spots: plan.spots, scenes: plan.scenes, ...(schema.formationMedia ? { media: mediaDoc() } : {}), version: version + 1 };
    saving = sb.from('formation_plans').update(body).eq('project_id', projectId).eq('version', version).select('version');
    const { data, error } = await saving;
    saving = null;
    if (error) { dirty = true; status('Not saved'); toast(friendlyError(error), 'error'); return; }
    if (!data?.length) {
      // Someone else saved first: show theirs rather than write over it.
      const latest = await loadPlan(projectId);
      if (latest) { plan = { stage: latest.stage, spots: latest.spots, scenes: latest.scenes }; version = latest.version; past = []; future = []; restore(snapshot()); takeMedia(latest.media); }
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

  // ---------- The clock: the choreo video, the music, or a timer ----------
  // And beside the stage, a video that follows it: the choreo video, another video in the project, or a YouTube link.
  let player = null;
  let follower = null;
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
  cleanups.push(() => { cancelAnimationFrame(frame); player?.destroy(); follower?.destroy(); });

  // Signed links, made once per file.
  const urls = new Map();
  const urlFor = async (key, make) => { if (!urls.has(key)) urls.set(key, make().catch(() => null)); return urls.get(key); };
  const choreoUrl = () => (choreo?.kind !== 'file' ? Promise.resolve(null) : guest ? Promise.resolve(choreo.url) : urlFor(`c:${choreo.take.storage_path}`, () => takeUrl(choreo.take.storage_path)));
  const musicUrl = () => (!media.music ? Promise.resolve(null) : guest ? Promise.resolve(media.music.url || null) : urlFor(`m:${media.music.path}`, () => takeUrl(media.music.path)));
  // The latest take of another video in the project.
  const refVideoUrl = () => {
    if (media.ref.kind !== 'video') return Promise.resolve(null);
    if (guest) return Promise.resolve(media.ref.url || null);
    return urlFor(`v:${media.ref.video_id}`, async () => {
      const { data } = await sb.from('takes').select('storage_path, thumb_path').eq('video_id', media.ref.video_id).is('deleted_at', null).order('number', { ascending: false }).limit(1).maybeSingle();
      refThumbs.set(media.ref.video_id, data?.thumb_path || null);
      return data ? takeUrl(data.storage_path) : null;
    });
  };
  const refThumbs = new Map();
  // The still shown before a video plays (the choreo's, or the other video's).
  const posterNow = async (ofRef) => (guest ? null : posterFor(ofRef && media.ref.kind === 'video' ? refThumbs.get(media.ref.video_id) : choreo?.take?.thumb_path));
  // The file the formations' time comes from, for lining a video up by the music (a YouTube video has no file here).
  const clockFileUrl = () => (media.clock === 'choreo' ? choreoUrl() : media.clock === 'music' ? musicUrl() : Promise.resolve(null));
  // The video beside the stage, as a file, when it is one.
  const refFileUrl = () => (media.ref.kind === 'choreo' ? choreoUrl() : refVideoUrl());
  const refOnClock = () => media.clock === 'choreo' && media.ref.kind === 'choreo';

  let setupId = 0;
  async function setupMedia() {
    const id = ++setupId;
    const at = now();
    const wasPlaying = isPlaying();
    if (wasPlaying) pause();
    player?.destroy(); follower?.destroy();
    player = null; follower = null; playing = false;
    const box = $('[data-media]'), hidden = $('[data-clock]');
    box.innerHTML = ''; hidden.innerHTML = '';
    const problem = (text) => { box.innerHTML = `<div class="practice-error"><p>${text}</p></div>`; };
    try {
      if (media.clock === 'choreo' && choreo) {
        const host = refOnClock() ? box : hidden;
        const url = await choreoUrl();
        if (id !== setupId) return;
        player = choreo.kind === 'file' ? (url ? filePlayer(host, url, host === box ? await posterNow(false) : null) : null) : youtubePlayer(host, choreo.id, () => problem('The choreo video can’t play here. The formations still do.'));
      } else if (media.clock === 'music') {
        const url = await musicUrl();
        if (id !== setupId) return;
        player = url ? filePlayer(hidden, url) : null;
      }
      if (!refOnClock() && media.ref.kind !== 'none') {
        const offErr = () => problem('This video can’t play here. The formations still do.');
        if (media.ref.kind === 'youtube' || (media.ref.kind === 'choreo' && choreo?.kind === 'youtube')) {
          follower = createFollower(box, { kind: 'youtube', id: media.ref.kind === 'youtube' ? media.ref.youtube : choreo.id, youtubePlayer, onError: offErr });
        } else {
          const url = await refFileUrl();
          if (id !== setupId) return;
          if (url) follower = createFollower(box, { kind: 'video', url, onError: offErr, poster: await posterNow(true) });
          else problem(media.ref.kind === 'video' ? 'This video isn’t in the project anymore. Pick another one in Music.' : 'The video can’t play here.');
        }
      }
    } catch { player = null; }
    if (id !== setupId) return;
    if (player) {
      player.on(() => { if (isPlaying()) loop(); paintControls(); });
      player.ready.then(() => { if (id !== setupId) return; if (at) player.seek(at); relayout(); paintControls(); });
    } else internal = at;
    paintVideoBox();
    relayout();
    paintAll();
  }
  function paintVideoBox() {
    const btn = $('[data-video-toggle]');
    btn.hidden = !hasVideo();
    btn.setAttribute('aria-pressed', String(showVideo && hasVideo()));
    const title = media.ref.kind === 'choreo' ? 'the choreo video' : media.ref.kind === 'youtube' ? 'the YouTube video' : 'the video';
    btn.title = `Show ${title} beside the stage`;
    $('[data-video-box]').hidden = !(showVideo && hasVideo());
    $('[data-fm-view]').classList.toggle('has-video', showVideo && hasVideo());
    placePip();
  }
  // Phones and tablets: the video floats small over the stage's top corner (under the line above the stage), so the
  // stage and timeline keep their place on screen. Tap it for a bigger view, tap again to shrink.
  function pipOn() { return matchMedia('(max-width: 900px)').matches; }
  function placePip() {
    const box = $('[data-video-box]');
    const svg = $('[data-stage] .fm-stage');
    if (!box || !svg || box.hidden || !pipOn()) { if (box) box.style.top = ''; return; }
    const view = $('[data-fm-view]').getBoundingClientRect();
    box.style.top = `${Math.round(svg.getBoundingClientRect().top - view.top + 8)}px`;
  }
  // The video beside the stage keeps up with the formations (its offset: seconds after the formations' time).
  const syncFollower = (at = now()) => follower?.sync(at + (media.ref.offset || 0), isPlaying(), 1);

  // ---------- Stage and timeline ----------
  const stage = createStage($('[data-stage]'), {
    editable: canEdit,
    onSelect: (id) => { selSpot = id; if (id) editHere(); paintStage(); paintPanel(); },
    onMove: (id, pt) => {
      if (!dragging) { checkpoint(); dragging = true; $('[data-fm-view]').classList.add('placing'); }
      const s = editHere();
      if (!s) return;
      s.pos[id] = pt;
      paintStage();
    },
    onMoveEnd: () => { dragging = false; $('[data-fm-view]').classList.remove('placing'); changed(); }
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
  const ro = new ResizeObserver(() => { if (tl) relayout(); placePip(); });
  ro.observe($('[data-timeline]'));
  ro.observe($('[data-stage]'));
  cleanups.push(() => ro.disconnect());
  $('[data-video-box]').addEventListener('click', (ev) => {
    if (!pipOn()) return;
    ev.preventDefault();
    ev.stopPropagation();
    $('[data-video-box]').classList.toggle('big');
  }, { capture: true });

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
    const mine = me ? plan.spots.find((x) => x.member_id === me) : null;
    hint.classList.toggle('warn', close > 0);
    let text = '';
    const t = now();
    if (!canEdit && mine && move) text = `You’re number ${mine.number}. Next ${untilWords(t, move.leaveAt, counts)}: ${moveWords(move.from, move.to)}.`;
    else if (isPlaying()) text = '';
    else if (!canEdit) text = mine ? `You’re number ${mine.number}. ${stageView === 'dancer' ? 'Left and right are as you face the audience.' : 'Switch to Dancer view to see it as you face the audience.'}` : 'Press Play to watch the formations move.';
    else if (list.length === 1) text = 'Add a second formation to watch everyone move.';
    else if (!holding) text = `On the way to formation ${Math.min(list.length, n + 1)}. Pick a dancer to change formation ${n}.`;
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
    syncFollower(at);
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
      paintVideoBox();
      syncFollower();
    } else if (b.matches('[data-side]')) { side = b.dataset.side; paintPanel(); }
    else if (b.matches('[data-share]')) import('./share.js').then(({ shareFormations }) => shareFormations(projectId, `Formations · ${p.project.title}`, { isOwner: p.isOwner, canManage: canShareLinks(p.project, p.isOwner) }));
    else if (b.matches('[data-export]')) exportVideo();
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
    if (side === 'media' && canEdit) return paintMediaTab(panel);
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
      <div class="fm-field"><div class="fm-field-head"><span>Move ${who ? esc(spotLabel(who, names)) : 'everyone'}</span>${who ? `<button type="button" class="link-btn" data-unpick>Move everyone</button>` : ''}</div>
        <div class="fm-nudge" role="group" aria-label="Move ${who ? esc(spotLabel(who, names)) : 'everyone'} half a step">
          <button type="button" data-nudge="0,1" aria-label="Back, away from the audience">${ic('up', 'solo')}</button>
          <button type="button" data-nudge="-1,0" aria-label="To stage right">${ic('back', 'solo')}</button>
          <button type="button" data-nudge="0,-1" aria-label="Front, toward the audience">${ic('down', 'solo')}</button>
          <button type="button" data-nudge="1,0" aria-label="To stage left">${ic('right', 'solo')}</button>
        </div>
        ${who ? '' : '<small>Pick a dancer on the stage to move just them.</small>'}</div>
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
        const mine = Boolean(me) && s.member_id === me;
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
      ${!canEdit && !guest ? `<p class="muted fm-side-note">${p.project.members_edit_formations ? '' : 'The project owner sets the formations.'}</p>` : ''}`;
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

  // ---------- Music and the video beside the stage (the Music tab) ----------
  // Saved with the plan, but not part of undo: they're settings, not steps in the choreography.
  const mediaDoc = () => {
    const out = { clock: media.clock };
    if (media.music) out.music = { path: media.music.path, name: media.music.name, duration: media.music.duration, bpm: media.music.bpm ?? null, start: media.music.start ?? 0 };
    if (media.tempo) out.tempo = { bpm: media.tempo.bpm, start: media.tempo.start ?? 0 };
    const r = media.ref;
    out.ref = { kind: r.kind, offset: Math.round((r.offset || 0) * 100) / 100, ...(r.kind === 'video' ? { video_id: r.video_id, title: r.title || '' } : {}), ...(r.kind === 'youtube' ? { youtube: r.youtube, title: r.title || '' } : {}) };
    return out;
  };
  function takeMedia(raw) {
    const next = mediaOf(raw, Boolean(choreo));
    const sameSource = next.clock === media.clock && next.music?.path === media.music?.path && next.ref.kind === media.ref.kind
      && next.ref.video_id === media.ref.video_id && next.ref.youtube === media.ref.youtube;
    media = next;
    counts = countsFor(media, choreoCounts);
    if (!sameSource) setupMedia();
  }
  // A change to the music or video: saved like any other, the player set up again when the source changed.
  function changedMedia({ source = false } = {}) {
    counts = countsFor(media, choreoCounts);
    dirty = true;
    status('Saving…');
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 700);
    if (source) setupMedia(); else { relayout(); paintAll(); }
    if (side === 'media') paintPanel();
  }

  let videos = null; // the project's other videos, loaded when the Music tab opens
  let busy = null; // what the Music tab is doing right now: 'upload' | 'tempo' | 'align'
  let busyText = '';
  const tapper = tapTempo();
  function paintMediaTab(panel) {
    if (videos === null) {
      videos = [];
      sb.from('videos').select('id, title, kind, created_at').eq('project_id', projectId).is('deleted_at', null).order('created_at', { ascending: false }).limit(200)
        .then(({ data }) => { videos = (data || []).filter((v) => v.kind !== 'choreo' && v.id !== p.project.choreo_video_id); if (side === 'media') paintPanel(); });
    }
    const m = media;
    const choice = (value, title, hint, disabled = false) => `<label class="fm-choice${m.clock === value ? ' on' : ''}${disabled ? ' off' : ''}"><input type="radio" name="fm-clock" value="${value}" ${m.clock === value ? 'checked' : ''} ${disabled ? 'disabled' : ''} data-clock-pick /><span><b>${title}</b><small>${hint}</small></span></label>`;
    const tempo = m.clock === 'music' ? m.music : m.tempo;
    const refVal = m.ref.kind === 'video' ? `video:${m.ref.video_id}` : m.ref.kind;
    const canLineUp = !refOnClock() && m.clock !== 'none' && (m.ref.kind === 'video' || (m.ref.kind === 'choreo' && choreo?.kind === 'file')) && !(m.clock === 'choreo' && choreo?.kind !== 'file');
    panel.innerHTML = `
      <div class="fm-side-head"><h2>Music</h2></div>
      <div class="fm-field"><span>Play the formations to</span>
        <div class="fm-choices" role="radiogroup" aria-label="Play the formations to">
          ${choice('choreo', 'The choreo video', choreo ? esc(choreoTitle(choreo)) : 'Add one in Practice first', !choreo)}
          ${choice('music', 'A music file', m.music ? `${esc(m.music.name)} · ${clock(m.music.duration || 0)}` : 'MP3, M4A, or WAV, up to 50 MB')}
          ${choice('none', 'No sound', 'A timer, for planning before the music is ready')}
        </div>
        ${m.clock === 'music' || (m.music && m.clock !== 'choreo') ? `<div class="fm-music-row">
          ${busy === 'upload' ? `<span class="muted" role="status">${esc(busyText)}</span>` : `<button type="button" class="btn small" data-music-pick>${ic('upload')}${m.music ? 'Replace' : 'Upload music'}</button>${m.music ? '<button type="button" class="link-btn" data-music-remove>Remove</button>' : ''}`}
        </div>` : ''}
        <input type="file" accept="${MUSIC_TYPES}" hidden data-music-file />
      </div>
      <div class="fm-field"><span>Counts</span>
        ${m.clock === 'choreo'
          ? `<p class="muted fm-side-note">${choreoCounts ? `From the choreo video: ${choreoCounts.bpm} BPM.` : 'None yet.'} Set the tempo and count 1 in <a href="${base}/practice" data-link>Practice</a>, and the timeline reads in counts here too.</p>`
          : m.clock === 'music' && !m.music ? '<p class="muted fm-side-note">Upload the song first.</p>'
          : `<div class="fm-tempo">
              <label class="fm-bpm"><span class="sr-only">Tempo in BPM</span><input type="number" inputmode="decimal" min="40" max="240" step="0.1" value="${tempo?.bpm ?? ''}" data-bpm /><small>BPM</small></label>
              ${m.clock === 'music' ? `<button type="button" class="btn small" data-detect ${busy ? 'disabled' : ''}>${busy === 'tempo' ? esc(busyText) : 'Find it'}</button>` : ''}
              <button type="button" class="btn small" data-tap title="Tap along with the beat">Tap</button>
            </div>
            <div class="fm-count1"><span class="muted">Count 1 at <b>${clockFine(tempo?.start ?? 0)}</b></span><button type="button" class="link-btn" data-count1 title="Make where the playhead is count 1">Set to now</button></div>
            <small class="muted">With the tempo and count 1, times read as counts and formations snap to half counts.</small>`}
      </div>
      <div class="fm-field"><span>Video beside the stage</span>
        <select data-ref aria-label="Video beside the stage">
          <option value="choreo" ${refVal === 'choreo' ? 'selected' : ''} ${choreo ? '' : 'disabled'}>The choreo video</option>
          ${videos.length || m.ref.kind === 'video' ? `<optgroup label="Videos in this project">${videos.map((v) => `<option value="video:${v.id}" ${refVal === `video:${v.id}` ? 'selected' : ''}>${esc(v.title)}</option>`).join('')}${m.ref.kind === 'video' && !videos.some((v) => v.id === m.ref.video_id) ? `<option value="video:${m.ref.video_id}" selected>${esc(m.ref.title || 'A video')}</option>` : ''}</optgroup>` : ''}
          <option value="youtube" ${refVal === 'youtube' ? 'selected' : ''}>A YouTube link…</option>
          <option value="none" ${refVal === 'none' ? 'selected' : ''}>No video</option>
        </select>
        ${m.ref.kind === 'youtube' ? `<input data-youtube placeholder="Paste a YouTube link" value="${m.ref.youtube ? `https://youtu.be/${esc(m.ref.youtube)}` : ''}" aria-label="YouTube link" />` : ''}
        ${!refOnClock() && m.ref.kind !== 'none' ? `<div class="fm-offset"><span>Starts</span>
            <button type="button" class="icon-btn" data-offset="-0.1" aria-label="A tenth of a second earlier">−</button>
            <output data-offset-out>${(m.ref.offset || 0) >= 0 ? '+' : '−'}${Math.abs(m.ref.offset || 0).toFixed(1)} s</output>
            <button type="button" class="icon-btn" data-offset="0.1" aria-label="A tenth of a second later">+</button>
            ${canLineUp ? `<button type="button" class="link-btn" data-lineup ${busy ? 'disabled' : ''}>${busy === 'align' ? esc(busyText) : 'Line up by the music'}</button>` : ''}
          </div>
          <small class="muted">${m.clock === 'none' ? 'It plays along with the timer.' : 'Muted, and kept in step with what the formations play to.'}</small>` : ''}
      </div>`;
  }
  async function pickMusic(file) {
    busy = 'upload'; busyText = 'Uploading…'; paintPanel();
    try {
      const up = await uploadMusic(projectId, file);
      busyText = 'Finding the tempo…'; paintPanel();
      let found = null;
      try { found = await detectTempo(up.local); } catch { found = null; }
      URL.revokeObjectURL(up.local);
      media.music = { path: up.path, name: up.name, duration: up.duration, bpm: found?.bpm ?? null, start: found?.start ?? 0 };
      media.clock = 'music';
      busy = null;
      changedMedia({ source: true });
      toast(found ? `Music added. The tempo sounds like ${found.bpm} BPM: check it by playing, or tap along.` : 'Music added. Add the tempo to see counts.');
      track('formations_music_added', { tempo: Boolean(found) });
    } catch (e) {
      busy = null; paintPanel();
      toast(e?.message && !e.statusCode ? e.message : friendlyError(e), 'error');
    }
  }
  const setTempo = (patch) => {
    const key = media.clock === 'music' ? 'music' : 'tempo';
    const cur = media[key] || {};
    media[key] = { ...cur, ...patch };
    if (key === 'tempo' && !media.tempo.bpm) media.tempo = null;
    changedMedia();
  };
  if (canEdit) {
    const panelEl = $('[data-panel]');
    panelEl.addEventListener('change', async (ev) => {
      const t = ev.target;
      if (side !== 'media') return;
      if (t.matches('[data-clock-pick]')) {
        media.clock = t.value;
        if (t.value === 'music' && !media.music) { paintPanel(); $('[data-music-file]', panelEl).click(); return; }
        changedMedia({ source: true });
      } else if (t.matches('[data-music-file]')) {
        const file = t.files?.[0];
        t.value = '';
        if (file) pickMusic(file);
        else if (!media.music) { media.clock = choreo ? 'choreo' : 'none'; paintPanel(); }
      } else if (t.matches('[data-bpm]')) {
        const v = Number(t.value);
        setTempo({ bpm: v >= 40 && v <= 240 ? Math.round(v * 10) / 10 : null });
      } else if (t.matches('[data-ref]')) {
        const v = t.value;
        if (v.startsWith('video:')) { const id = v.slice(6); media.ref = { kind: 'video', video_id: id, title: videos.find((x) => x.id === id)?.title || '', offset: 0 }; }
        else if (v === 'youtube') { media.ref = { kind: 'youtube', youtube: null, offset: 0 }; paintPanel(); $('[data-youtube]', panelEl)?.focus(); return; }
        else media.ref = { kind: v, offset: 0 };
        if (!showVideo && media.ref.kind !== 'none') { showVideo = true; save(VIDEO_KEY, '1'); }
        changedMedia({ source: true });
      } else if (t.matches('[data-youtube]')) {
        const id = youtubeId(t.value);
        if (!id) { toast('That doesn’t look like a YouTube link.', 'error'); return; }
        media.ref = { kind: 'youtube', youtube: id, title: '', offset: 0 };
        if (!showVideo) { showVideo = true; save(VIDEO_KEY, '1'); }
        changedMedia({ source: true });
      }
    });
    panelEl.addEventListener('click', async (ev) => {
      const b = ev.target.closest('button');
      if (!b || side !== 'media') return;
      if (b.matches('[data-music-pick]')) $('[data-music-file]', panelEl).click();
      else if (b.matches('[data-music-remove]')) {
        media.music = null;
        if (media.clock === 'music') media.clock = choreo ? 'choreo' : 'none';
        changedMedia({ source: true });
        toast('Music removed.');
      } else if (b.matches('[data-detect]')) {
        busy = 'tempo'; busyText = 'Listening…'; paintPanel();
        try {
          const found = await detectTempo(await musicUrl());
          busy = null;
          if (!found) { paintPanel(); return toast('Couldn’t hear a steady beat. Tap along instead.'); }
          setTempo(found);
          toast(`Sounds like ${found.bpm} BPM. Play it to check the counts.`);
        } catch { busy = null; paintPanel(); toast('Couldn’t read this file. Tap along instead.', 'error'); }
      } else if (b.matches('[data-tap]')) {
        const bpm = tapper.tap();
        b.textContent = bpm ? `${bpm} BPM` : `Tap ${tapper.count()}`;
        if (bpm) { clearTimeout(b._t); b._t = setTimeout(() => setTempo({ bpm }), 900); }
      } else if (b.matches('[data-count1]')) {
        setTempo({ start: Math.round(now() * 100) / 100 });
        toast('Count 1 set.');
      } else if (b.matches('[data-offset]')) {
        media.ref.offset = Math.round(((media.ref.offset || 0) + Number(b.dataset.offset)) * 10) / 10;
        changedMedia();
      } else if (b.matches('[data-lineup]')) {
        busy = 'align'; busyText = 'Listening…'; paintPanel();
        try {
          const [a, r] = await Promise.all([clockFileUrl(), refFileUrl()]);
          const found = a && r ? await offsetByMusic(a, r, (stage) => { busyText = stage.replace(/this take/, 'the music').replace(/the other video/, 'the video'); const x = $('[data-lineup]', panelEl); if (x) x.textContent = busyText; }, { lagFrom: -90, lagTo: 90, seconds: 150 }) : null;
          busy = null;
          if (found === null) { paintPanel(); return toast('Couldn’t match the music. Use − and + instead.'); }
          media.ref.offset = Math.round(found * 100) / 100;
          changedMedia();
          toast('Lined up by the music.');
        } catch { busy = null; paintPanel(); toast('Couldn’t match the music. Use − and + instead.', 'error'); }
      }
    });
  }

  // ---------- Export as a video ----------
  let exporting = null;
  async function exportVideo() {
    if (exporting) return;
    const { exportSupport, exportFormations } = await import('../formation-export.js');
    const support = await exportSupport();
    if (!support) return toast('This browser can’t make videos. Try Chrome or Edge on a computer.', 'error');
    const refIsYoutube = media.ref.kind === 'youtube' || (media.ref.kind === 'choreo' && choreo?.kind === 'youtube');
    const soundIsYoutube = media.clock === 'choreo' && choreo?.kind === 'youtube';
    const hasRef = media.ref.kind !== 'none' && !refIsYoutube;
    const el = document.createElement('dialog');
    el.className = 'dialog';
    el.innerHTML = `<form class="dialog-card fm-export-card" method="dialog">
      <h2>Export as a video</h2>
      <p class="muted">An MP4 of the stage moving in time, ${clock(length())} long. It’s made on this device; nothing is uploaded.</p>
      <label class="check-row"><input type="checkbox" data-x-video ${hasRef ? 'checked' : 'disabled'} /> <span><b>The video beside the stage</b><small>${hasRef ? 'Side by side with the stage.' : refIsYoutube ? 'A YouTube video can’t go into an export.' : 'Pick one in Music first.'}</small></span></label>
      <label class="check-row"><input type="checkbox" data-x-sound ${media.clock !== 'none' && !soundIsYoutube && support.audio ? 'checked' : 'disabled'} /> <span><b>Sound</b><small>${media.clock === 'none' ? 'There’s no music yet.' : soundIsYoutube ? 'The sound of a YouTube video can’t go into an export.' : support.audio ? (media.clock === 'music' ? 'The music.' : 'The choreo video’s sound.') : 'This browser can’t add sound to a video.'}</small></span></label>
      <label class="check-row"><input type="checkbox" data-x-dancer ${stageView === 'dancer' ? 'checked' : ''} /> <span><b>Dancer view</b><small>The audience at the top, as you face them.</small></span></label>
      <div class="fm-export-progress" data-x-progress hidden><div class="bar"><i data-x-bar></i></div><span class="muted" data-x-text>Starting…</span></div>
      <div class="dialog-actions"><button type="button" class="btn ghost" data-x-cancel>Cancel</button><button type="button" class="btn primary" data-x-go>Export</button></div>
    </form>`;
    document.body.append(el);
    el.showModal();
    let ctrl = null;
    const close = () => { ctrl?.abort(); el.close(); };
    el.addEventListener('close', () => { ctrl?.abort(); el.remove(); exporting = null; });
    $('[data-x-cancel]', el).addEventListener('click', close);
    $('[data-x-go]', el).addEventListener('click', async (ev) => {
      const go = ev.currentTarget;
      go.disabled = true;
      go.setAttribute('aria-busy', 'true');
      $$('input', el).forEach((i) => { i.disabled = true; });
      $('[data-x-progress]', el).hidden = false;
      const bar = $('[data-x-bar]', el), text = $('[data-x-text]', el);
      ctrl = new AbortController();
      exporting = ctrl;
      if (isPlaying()) pause();
      try {
        const withVideo = $('[data-x-video]', el).checked;
        const withSound = $('[data-x-sound]', el).checked;
        const videoUrl = withVideo ? await refFileUrl() : null;
        const soundUrl = withSound ? await clockFileUrl() : null;
        const dancer = $('[data-x-dancer]', el).checked;
        const res = await exportFormations({
          plan, names, counts, me: guest ? null : me, length: length(),
          view: dancer ? 'dancer' : 'audience',
          title: `${p.project.title} · Formations`,
          video: videoUrl ? { url: videoUrl, offset: refOnClock() ? 0 : media.ref.offset || 0 } : null,
          sound: soundUrl ? { url: soundUrl } : null,
          signal: ctrl.signal,
          onProgress: (f) => { bar.style.width = `${Math.round(f * 100)}%`; text.textContent = f < 1 ? `Making the video… ${Math.round(f * 100)}%` : 'Done'; }
        });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(res.blob);
        a.download = `${p.project.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() || 'Formations'} formations.mp4`;
        document.body.append(a); a.click(); a.remove();
        setTimeout(() => URL.revokeObjectURL(a.href), 60e3);
        track('formations_exported', { video: res.withVideo, sound: res.withSound });
        el.close();
        toast(withSound && !res.withSound ? 'Video saved, without sound: this file’s sound couldn’t be read.' : withVideo && !res.withVideo ? 'Video saved, without the video beside the stage: it couldn’t be read.' : 'Video saved to your downloads.');
      } catch (e) {
        if (e?.name === 'AbortError') return;
        go.disabled = false;
        go.removeAttribute('aria-busy');
        $('[data-x-progress]', el).hidden = true;
        $$('input', el).forEach((i) => { i.disabled = false; });
        toast(e?.message || 'Couldn’t make the video.', 'error');
      }
    });
  }

  // ---------- Live: someone else's saves show up here ----------
  const channel = guest ? null : sb.channel(`formations:${projectId}`)
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'formation_plans', filter: `project_id=eq.${projectId}` }, ({ new: next }) => {
      if (!next || next.version <= version || dirty || saving || dragging) return;
      plan = { stage: next.stage, spots: next.spots, scenes: next.scenes };
      version = next.version;
      past = []; future = [];
      if (!plan.scenes.some((x) => x.id === selId)) selId = sortScenes(plan.scenes)[0]?.id;
      stage.set({ stage: plan.stage, spots: plan.spots });
      if (next.media) takeMedia(next.media);
      relayout(); paintAll();
    })
    .subscribe();
  if (channel) cleanups.push(() => sb.removeChannel(channel));

  // Leaving with a change not yet saved: save it now.
  const flush = () => { if (dirty) { clearTimeout(saveTimer); persist(); } tellTeam(); };
  window.addEventListener('pagehide', flush);
  cleanups.push(() => { window.removeEventListener('pagehide', flush); flush(); });

  requestAnimationFrame(() => { relayout(); paintAll(); });
  setupMedia();
  if (guest) wireGuestJoin(guest, { page: 'formations' });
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


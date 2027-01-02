import { ic } from './icons.js';
import { cols, schema, notChoreo, canShareLinks } from './client.js';
import { overlayChrome } from './player-chrome.js';
import { volumeControl, wireVolume } from './volume.js';
import { thumbUrls } from './thumbs.js';
import { sb, $, $$, esc, fmt, fmtFine, timeAgo, toast, friendlyError, dialog, actionSheet, withUploadBar, wasCanceled, loadMembers, avatar, takeUrl, isEnter } from './client.js';
import { uploadTake } from './upload.js';
import { COLORS, TOOLS, placeLayer, paintSketches, sketchShowsAt, startDrawing } from './sketch.js';
import { countAt, countLabel, eightStarts, tapTempo } from './counts.js';
import { offsetByMusic, follow } from './compare.js';

import { nextInQueue } from './views/queue.js';
import { shareVideo } from './views/share.js';
import { copyInvite, confirmDeleteVideo, removeTakeFiles, restoreFromTrash, renameVideo } from './views/project.js';
import { reviewTips, explainPrivate, track, track as logEvent, seen, markSeen, sampleMoment } from './onboarding.js';
import { shiftBetween, alignTake } from './align.js';
import { practiceHref, choreoKey, loadTakeShift, saveTakeShift, shiftByMusic } from './choreo-align.js';
import { loadPlan, createMini, onChoreoClock } from './formation-mini.js';
import { sceneIndexAt } from './formation-model.js';
import { personLink, empty } from './views/shared.js';
import { shareChoice, celebrate } from './progress-card.js';
import { addToPage } from './views/pages.js';
import { CATEGORIES, catLabel, catChip, catHint, catColor, starterKeys } from './categories.js';

// Slow is for learning a move; 1.25–1.5× is for skimming a long run-through. Picked from a menu, or < and >.
const SPEEDS = [0.25, 0.5, 0.75, 1, 1.25, 1.5];
const SPEED_KEY = 'looproom:speed';
const savedSpeed = () => { try { const s = Number(localStorage.getItem(SPEED_KEY)); return SPEEDS.includes(s) ? s : 1; } catch { return 1; } };

// The review screen: one video, its takes, and the team's notes on them.

export async function mountReview({ projectId, videoId, me, view, navigate, setCrumbs }) {
  // The notes only need the video's id: they load alongside the video rather than after the page is drawn.
  const notesQuery = () => sb.from('notes')
    .select(cols('id, take_id, t_start, t_end, body, status, author_id, private_to, created_at, edited_at, resolved_at, sketch, category, note_reactions(user_id), note_replies(id, author_id, body, created_at), note_mentions(user_id)'))
    .eq('video_id', videoId).order('t_start');
  let notesEarly = Promise.resolve(notesQuery());
  notesEarly.catch(() => {});
  // A short loop shows tenths (00:01.2–00:01.7), so both ends never read as the same second.
  const loopSpan = (l) => (l.end - l.start < 10 ? `${fmtFine(l.start)}–${fmtFine(l.end)}` : `${fmt(l.start)}–${fmt(l.end)}`);
  const [{ data: project, error: pErr }, { data: video, error: vErr }, { data: takes, error: tErr }, members] = await Promise.all([
    sb.from('projects').select(cols('id, title, is_sample, created_by, choreo_video_id, choreo_youtube, choreo_bpm, choreo_count_start, members_share_links')).eq('id', projectId).single(),
    sb.from('videos').select(`id, title, created_by, request_id, bpm, requests!videos_request_id_fkey(title)${schema.videoKind ? ', kind' : ''}`).eq('id', videoId).eq('project_id', projectId).single(),
    sb.from('takes').select(cols('id, number, storage_path, thumb_path, created_at, uploaded_by, count_start, align, message')).eq('video_id', videoId).order('number'),
    loadMembers(projectId)
  ]);
  // A video (or project) that's gone: deleted, or an old link to a sample that has since been reset. Say so, with a
  // way back, instead of an error page. Supabase answers PGRST116 when a .single() finds no row.
  if (pErr?.code === 'PGRST116' || vErr?.code === 'PGRST116') {
    const toProject = !pErr;
    setCrumbs([['Projects', '/app/projects'], ...(toProject ? [[project.title, `/app/p/${projectId}`]] : [])]);
    view.innerHTML = `<section class="page">${empty('video', 'This video isn’t available', toProject ? 'It may have been deleted, or the sample was reset since this link was opened.' : 'This project may have been deleted, or you’re no longer in it.', `<a class="btn" href="${toProject ? `/app/p/${projectId}` : '/app/projects'}" data-link>${toProject ? 'Back to the project' : 'Back to Projects'}</a>`)}</section>`;
    return null;
  }
  if (pErr || vErr || tErr) throw pErr || vErr || tErr;
  // The choreo video is practiced, not reviewed (migration 059): its link opens Practice.
  if (video.kind === 'choreo') { navigate(`/app/p/${projectId}/practice`, { replace: true }); return null; }
  // Notes can open their moment in the choreo video once the project has one (and migration 067 is in).
  const withChoreo = Boolean(schema.choreoAlign && (project.choreo_video_id || project.choreo_youtube));
  // Formations (migrations 086, 087): where everyone stands at this moment of the take, once the take is lined up with
  // the choreo video (the plan runs on the choreo video's clock). shift: seconds to add to the take's time.
  const fm = { plan: null, shift: null, mini: null, on: false, ready: false };
  // A note about formations says which one it's in: "Formation 3 · Chorus hit".
  const formationTag = (n) => {
    if (n.category !== 'formation' || !fm.plan || fm.shift === null) return '';
    const d = sceneIndexAt(fm.plan.scenes, Number(n.t_start) + fm.shift);
    return d ? `<button type="button" class="fm-note-tag" data-fm-note="${n.id}" title="Show this formation beside the video">${ic('people')}Formation ${d.index}${d.scene.label ? ` · ${esc(d.scene.label)}` : ''}</button>` : '';
  };
  setCrumbs([['Projects', '/app/projects'], [project.title, `/app/p/${projectId}`], [video.title]]);
  const base = `/app/p/${projectId}/v/${videoId}`;
  // Remembered so a later upload from the project page can offer to stack onto this video.
  try { localStorage.setItem(`looproom:lastVideo:${projectId}`, videoId); } catch {}
  const isOwner = members.some((m) => m.user_id === me.id && m.role === 'owner');
  // The sample is its creator's sandbox: they can always clear it out, even after handing ownership away.
  const sampleMine = project.is_sample && project.created_by === me.id;
  const canManageVideo = isOwner || video.created_by === me.id;
  const canDeleteVideo = canManageVideo || sampleMine;
  // Set once the take on screen is known (below).
  let canDeleteTake = false;
  const nameOf = (id) => members.find((m) => m.user_id === id)?.name || 'Former member';
  // Who uploaded this take: their photo and name, opening their profile. Someone who left the project is plain text.
  const uploader = (id) => {
    const name = nameOf(id);
    const who = members.some((m) => m.user_id === id)
      ? `<a class="uploader" href="/app/people/${id}" data-link>${avatar(name, id, 'xs')}<span>${esc(name)}</span></a>`
      : esc(name);
    return `<span class="byline">uploaded by ${who.replace('class="uploader"', 'class="uploader after-text"')}</span>`;
  };

  if (!takes.length) {
    view.innerHTML = `<section class="page"><div class="empty"><div class="empty-icon">${ic('video', 'solo')}</div><h2>No takes yet</h2><p>Upload the first take of “${esc(video.title)}”. If an upload stopped, pick the same file again — it continues where it left off.</p><button class="btn primary" data-upload>Upload Take 1</button></div></section><input type="file" accept="video/mp4,video/quicktime,video/webm" hidden data-file />`;
    wireUpload();
    return null;
  }

  // Opening a video counts as having seen it (Review queue).
  sb.from('video_views').upsert({ user_id: me.id, video_id: videoId, seen_at: new Date().toISOString() }).then(() => {});
  const queue = nextInQueue(projectId, videoId);

  const wanted = Number(new URLSearchParams(location.search).get('take'));
  const take = takes.find((t) => t.number === wanted) || takes[takes.length - 1];
  const takeNo = Object.fromEntries(takes.map((t) => [t.id, t.number]));
  canDeleteTake = takes.length > 1 && (isOwner || take.uploaded_by === me.id || sampleMine);
  const signed = { signedUrl: await takeUrl(take.storage_path) };
  // What shows before it plays: the take's still, like YouTube's thumbnail. Without one, ask for the first frame
  // (#t): iPhone otherwise draws nothing until you press play, a black box.
  const poster = take.thumb_path ? (await thumbUrls([take.thumb_path]).catch(() => ({})))[take.thumb_path] : null;

  const showCountsPref = () => { try { return localStorage.getItem('looproom:counts') !== '0'; } catch { return true; } };
  const r = { counts: { bpm: video.bpm === null || video.bpm === undefined ? null : Number(video.bpm), start: take.count_start === null || take.count_start === undefined ? null : Number(take.count_start) }, showCounts: showCountsPref(), countDraft: null, countKey: '', compare: { on: false, offset: 0, aligned: null, src: null, url: null, options: null }, abStart: null, sketch: null, sketchAt: 0, drawing: null, tool: 'pen', color: COLORS[0], shownKey: '', openThreads: new Set(), notes: [], selected: null, loop: null, mode: 'point', rangeStart: null, rangeEnd: null, speed: 1, nowIds: new Set(), nowKey: '', listTouched: 0, justPinned: null, asked: new Set(), starter: null, mirror: localStorage.getItem('looproom:mirror') === '1', frame: 0 };
  // Carried notes someone answered “Not yet” on for this take.
  try { r.notYet = new Set(JSON.parse(localStorage.getItem(`looproom:notYet:${take.id}`) || '[]')); } catch { r.notYet = new Set(); }

  // A video nobody else can see yet: the next useful step is getting the team in. Dismissed per project.
  let alone = !project.is_sample && members.length === 1;
  try { alone &&= localStorage.getItem(`looproom:inviteStrip:${projectId}`) !== 'hidden'; } catch {}

  view.innerHTML = `<section class="review">
    <header class="review-head">
      <div><h1>${esc(video.title)}</h1><p class="muted">${esc(project.title)}${video.request_id ? ` · for <a class="link" href="/app/p/${projectId}/requests/${video.request_id}" data-link>${esc(video.requests?.title || 'an assignment')}</a>` : ''} <span class="meta-by"><span class="meta-sep">· </span>${uploader(take.uploaded_by)} · ${timeAgo(take.created_at)}</span>${project.is_sample ? ' <span class="meta-by"><span class="meta-sep">· </span>Music isn’t included in the sample</span>' : ''}</p>${take.message ? `<p class="take-message">“${esc(take.message)}”</p>` : ''}</div>
      ${project.choreo_video_id || project.choreo_youtube ? `<a class="btn small review-practice" href="/app/p/${projectId}/practice?from=review" data-link title="Practice the choreo video, section by section">${ic('loop')}Practice the choreo</a>` : ''}
      ${queue ? `<div class="queue-nav"><small>${queue.position} of ${queue.total} in your queue</small>${queue.next ? `<a class="btn small primary" href="${queue.next}" data-link title="Shift+N">Next video${ic('right', 'after')}</a>` : '<a class="btn small" href="/app/queue" data-link>Back to queue</a>'}</div>` : ''}
      <div class="take-tabs" role="tablist" aria-label="Takes">${takes.length > 1 ? takes.map((t) => `<a role="tab" href="${base}?take=${t.number}" data-link data-replace aria-selected="${t.id === take.id}">Take ${t.number}</a>`).join('') : ''}<button class="btn small" data-upload title="Another try of the same piece — open notes carry over">${ic('upload')}<span class="wide-only">Upload new take</span><span class="narrow-only">New take</span></button><button class="btn small wide-only" data-compare-toggle aria-pressed="false" title="Play another take or video side by side (C)">${ic('compare')}Compare</button><button class="btn small wide-only" data-share-video title="A progress card for Instagram, or a read-only link">Share</button><button class="icon-btn more-btn${canManageVideo || canDeleteVideo || canDeleteTake ? '' : ' narrow-only'}" data-video-more aria-label="More actions" title="More actions">${ic('more', 'solo')}</button></div>
    </header>
    ${alone ? `<div class="invite-strip" data-invite-strip><p><b>Only you can see this so far.</b> <span>Want a second pair of eyes? Invite a coach or your team to watch it and leave notes.</span></p><button class="btn small primary" data-invite-copy="review">Copy invite link</button><button class="icon-btn" data-invite-dismiss aria-label="Dismiss" title="Dismiss">${ic('x', 'solo')}</button></div>` : ''}
    <div class="review-layout">
      <div class="player-col">
        <div class="player-pair" data-pair>
        <div class="player ${r.mirror ? 'mirrored' : ''}" data-player>
          <video src="${esc(poster ? signed.signedUrl : `${signed.signedUrl}#t=0.001`)}" ${poster ? `poster="${esc(poster)}"` : ''} playsinline preload="metadata" data-video></video>
          <span class="pair-label">Take ${take.number}</span>
          <span class="count-badge" data-count-badge hidden></span>
          <svg class="sketch-layer" data-sketch-layer aria-hidden="true"></svg>
          <div class="sketch-bar" data-sketch-bar hidden>
            <div class="sketch-group" role="group" aria-label="Tool">${TOOLS.map(([k, icon, label]) => `<button type="button" data-tool="${k}" title="${label}" aria-label="${label}" aria-pressed="${k === 'pen'}">${icon}</button>`).join('')}</div>
            <div class="sketch-group" role="group" aria-label="Color">${COLORS.map((c, i) => `<button type="button" class="swatch" data-color="${c}" style="--c:${c}" aria-label="Color ${i + 1}" aria-pressed="${i === 0}"></button>`).join('')}</div>
            <div class="sketch-group"><button type="button" data-sketch-undo title="Undo (Ctrl+Z)" aria-label="Undo">${ic('undo', 'solo')}</button><button type="button" data-sketch-clear title="Clear" aria-label="Clear">${ic('x', 'solo')}</button></div>
            <button type="button" class="sketch-done" data-sketch-done>Done</button>
          </div>
          <span class="player-badge"><b class="mirror-badge">${ic('mirror')}Mirrored</b><span data-time-overlay>00:00.0</span></span>
          <button class="big-play" data-play aria-label="Play or pause (Space)">${ic('play', 'solo')}</button>
        </div>
        <div class="player compare-pane ${r.mirror ? 'mirrored' : ''}" data-compare hidden>
          <video playsinline muted preload="auto" data-video2></video>
          <span class="pair-label" data-compare-label></span>
          <span class="count-badge" data-count-badge2 hidden></span>
        </div>
        <div class="fm-pane" data-fm-pane hidden></div>
        </div>
        <div class="timeline"><span data-cur>00:00</span><div class="track" data-track title="Drag to scrub" role="slider" aria-label="Playback position"><span class="t-loop" data-tloop hidden></span><span class="t-draft" data-tdraft hidden></span><span class="t-fill" data-tfill></span><span data-eights></span><span data-markers></span><span class="t-head" data-thead></span></div><span data-dur>--:--</span></div>
        <div class="controls"><button data-play aria-label="Play or pause (Space)">${ic('play', 'solo')}</button>${volumeControl()}<span class="speed-wrap"><button data-speed title="Playback speed (&lt; &gt;)" aria-haspopup="menu" aria-expanded="false">1×</button><div class="speed-menu" role="menu" aria-label="Playback speed" data-speed-menu hidden>${[...SPEEDS].reverse().map((s) => `<button type="button" role="menuitemradio" aria-checked="false" data-set-speed="${s}">${s === 1 ? 'Normal' : `${s}×`}</button>`).join('')}</div></span><button class="toggle-btn" data-ab title="Loop any part: tap at the start, then at the end (B)" aria-label="A–B">${ic('loop')}<span class="ctl-label">A–B</span></button><button class="toggle-btn" data-counts-toggle aria-pressed="false" title="Show dance counts from the tempo (T to tap)" aria-label="Counts">${ic('music')}<span class="ctl-label">Counts</span></button><span class="loop-chip" data-loopchip></span><span class="spacer"></span><button class="toggle-btn" data-fm-toggle aria-pressed="false" title="Where everyone stands at this moment (O)" aria-label="Formations" hidden>${ic('people')}<span class="ctl-label">Formations</span></button><button class="toggle-btn" data-mirror aria-pressed="${r.mirror}" title="Mirror mode (M)" aria-label="Mirror">${ic('mirror')}<span class="ctl-label">Mirror</span></button><button class="toggle-btn theater-btn" data-theater aria-pressed="false" title="Theater mode (W)" aria-label="Theater mode">${ic('theater', 'solo')}</button><button class="toggle-btn full-btn" data-full aria-pressed="false" title="Full screen (F)" aria-label="Full screen">${ic('expand', 'solo')}</button></div>
        <div class="counts-panel" data-counts-panel hidden>
          <div class="counts-row">
            <button type="button" class="tap-btn" data-tap>Tap the beat <small>(T)</small></button>
            <label class="bpm-field"><input type="number" min="40" max="240" step="0.1" inputmode="decimal" data-bpm placeholder="120" aria-label="Tempo in BPM" /><span>BPM</span></label>
            <button type="button" class="btn small" data-count-one>Count 1 is here · <b data-count-one-at>00:00.0</b></button>
          </div>
          <p class="counts-hint" data-counts-hint>Play the music and tap along, or type the BPM. Then pause on count 1 of the first eight.</p>
          <div class="counts-actions"><label class="check-inline"><input type="checkbox" data-counts-show ${r.showCounts ? 'checked' : ''} /> Show counts on the video</label><span class="spacer"></span><button type="button" class="mini ghost" data-counts-clear>Clear</button><button type="button" class="btn small primary" data-counts-save>Save counts</button></div>
        </div>
        <div class="compare-bar" data-compare-bar hidden>
          <label class="compare-pick"><span>Compare with</span><select data-compare-pick></select></label>
          <div class="compare-align"><span class="compare-offset" data-compare-offset></span><button type="button" class="mini" data-nudge="-0.1" title="Move the other video 0.1 s earlier">−0.1s</button><button type="button" class="mini" data-nudge="0.1" title="Move the other video 0.1 s later">+0.1s</button><button type="button" class="mini" data-sync-music title="Line both videos up by their music">${ic('music')}Sync by music</button></div>
          <button type="button" class="mini ghost" data-compare-close aria-label="Close compare">${ic('x', 'solo')}</button>
        </div>
      </div>
      <aside class="notes-col">
        <div class="take-summary" data-summary></div>
        <div class="note-filters" data-note-filters hidden></div>
        <div class="note-list" data-list></div>
        <form class="composer" data-composer>
          <button type="button" class="composer-open" data-composer-open><span class="co-plus" aria-hidden="true">${ic('plus', 'solo')}</span><span class="co-label" data-co-label>Add a note</span><span class="co-at">${ic('at')}<span data-at2>00:00.0</span></span></button>
          <div class="composer-body">
          <div class="seg dark" role="tablist"><button type="button" role="tab" data-mode="point">${ic('at')}At <span data-at>00:00.0</span></button><button type="button" role="tab" data-mode="range">${ic('range')}Range</button></div>
          <div class="range-row" data-range hidden><button type="button" data-mark="start">Start <b data-rs>—</b></button><span>${ic('right', 'solo')}</span><button type="button" data-mark="end">End <b data-re>—</b></button><small>or press [ and ]</small><button type="button" class="mini" data-loop-range hidden>${ic('loop')}Loop</button></div>
          <div class="composer-field"><textarea data-input rows="2" maxlength="2000" placeholder="What should change at this moment? Type @ to mention someone"></textarea><div class="mention-menu" data-mentions role="listbox" hidden></div></div>
          <div class="composer-foot"><label class="visibility"><span class="sr-only">Who can see this note</span><select data-visibility>
            <option value="">Everyone</option>
            ${members.filter((m) => m.user_id !== me.id).sort((a, b) => (b.user_id === take.uploaded_by) - (a.user_id === take.uploaded_by)).map((m) => `<option value="${m.user_id}">Private to ${esc(m.name)}${m.user_id === take.uploaded_by ? ' (in this take)' : ''}</option>`).join('')}
          </select></label><button type="button" class="btn small ghost draw-btn" data-draw aria-pressed="false" title="Draw on the frame (D)">${ic('pen')}Draw</button><span class="sketch-chip" data-sketch-chip hidden></span><button class="btn primary small" type="submit">Add note</button></div>
          </div>
        </form>
      </aside>
    </div>
  </section>
  <input type="file" accept="video/mp4,video/quicktime,video/webm" hidden data-file />`;

  const videoEl = $('[data-video]');
  wireVolume($('[data-vol]').parentElement, ({ muted, volume }) => { videoEl.muted = muted; videoEl.volume = volume; });
  // Some browsers can't decode certain phone formats (older iPhone HEVC uploads). Say so instead of showing a black box.
  const cantPlay = () => {
    if (!videoEl.isConnected || $('[data-cant-play]')) return;
    $('[data-player]').insertAdjacentHTML('beforeend', `<div class="cant-play" data-cant-play><b>This take can’t play in this browser.</b><span>It was recorded in a format (often iPhone HEVC) this browser doesn’t support. Open it in Safari, or ask ${esc(nameOf(take.uploaded_by))} to upload it again — dancerly now converts phone videos automatically.</span></div>`);
  };
  videoEl.addEventListener('error', cantPlay);
  videoEl.addEventListener('loadedmetadata', () => { if (!videoEl.videoWidth) cantPlay(); });
  const duration = () => (Number.isFinite(videoEl.duration) ? videoEl.duration : 0);
  const pct = (sec) => `${duration() ? Math.min(100, Math.max(0, (sec / duration()) * 100)) : 0}%`;

  // ---------- Notes ----------
  async function loadNotes() {
    // The first time, the notes that started loading with the video.
    const first = notesEarly;
    notesEarly = null;
    const { data, error } = await (first || notesQuery());
    if (error) return toast(friendlyError(error), 'error');
    r.notes = data.map((n) => {
      // A note from another take moves to the same moment in this one, when the takes are lined up.
      const shift = n.take_id === take.id ? 0 : shiftBetween(takes.find((t) => t.id === n.take_id), take);
      const move = (t) => (t === null ? null : Math.max(0, Number(t) + (shift || 0)));
      return { ...n, t_start: move(n.t_start), t_end: move(n.t_end), shifted: Boolean(shift), unaligned: shift === null, note_replies: [...(n.note_replies || [])].sort((a, b) => a.created_at.localeCompare(b.created_at)) };
    });
    paintNotes();
    classifyPending();
  }
  // Notes without a focus area yet get one from the AI, in the background (each note is asked about once per visit).
  async function classifyPending() {
    if (!schema.noteCategories) return;
    const ids = r.notes.filter((n) => !n.category && !r.asked.has(n.id)).map((n) => n.id).slice(0, 40);
    if (!ids.length) return;
    ids.forEach((id) => r.asked.add(id));
    const { data, error } = await sb.functions.invoke('classify-notes', { body: { note_ids: ids } });
    if (error || !data?.classified?.length) return;
    for (const c of data.classified) { const n = r.notes.find((x) => x.id === c.id); if (n && !n.category) n.category = c.category; }
    paintNotes();
  }
  // On this take you see its own notes plus anything from earlier takes that isn't fixed yet.
  const visibleNotes = () => r.notes.filter((n) => takeNo[n.take_id] <= take.number && (n.take_id === take.id || n.status !== 'resolved'));
  // Filter and sort, the Notion way: one row of pills (Who, Status, Focus area), each opening a checklist, and Sort.
  // Nothing picked in a pill means all of it. The timeline markers follow the filter. Remembered on this device.
  const FILTER_KEY = 'dancerly:note-filter';
  const STATUSES = [['open', 'Not started'], ['practicing', 'Working on it'], ['resolved', 'Fixed']];
  const nf = (() => {
    let saved = {};
    try { saved = JSON.parse(localStorage.getItem(FILTER_KEY) || '{}'); } catch {}
    // Older saved filters: show = all / open / mine, and one focus area ('cat').
    const statuses = Array.isArray(saved.statuses) ? saved.statuses : saved.show === 'open' ? ['open', 'practicing'] : [];
    const cats = Array.isArray(saved.cats) ? saved.cats : saved.cat ? [saved.cat] : [];
    const who = saved.who === 'mine' || saved.show === 'mine' ? 'mine' : 'all';
    return { who, statuses: statuses.filter((x) => STATUSES.some(([k]) => k === x)), cats, sort: saved.sort === 'new' ? 'new' : 'time' };
  })();
  const saveFilter = () => { try { localStorage.setItem(FILTER_KEY, JSON.stringify(nf)); } catch {} };
  const uploaderOf = Object.fromEntries(takes.map((t) => [t.id, t.uploaded_by]));
  const forMeNote = (n) => n.author_id !== me.id && (n.private_to === me.id || uploaderOf[n.take_id] === me.id || (n.note_mentions || []).some((x) => x.user_id === me.id));
  // f: the filter to test against (by default the current one); counts use it with one part swapped.
  const passes = (n, f = nf) => (f.who !== 'mine' || forMeNote(n)) && (!f.statuses.length || f.statuses.includes(n.status)) && (!f.cats.length || f.cats.includes(n.category));
  const filtering = () => nf.who !== 'all' || nf.statuses.length > 0 || nf.cats.length > 0;
  const shownNotes = () => {
    const list = visibleNotes().filter((n) => passes(n));
    return nf.sort === 'new' ? [...list].sort((a, b) => b.created_at.localeCompare(a.created_at)) : list;
  };
  const changed = (what) => { saveFilter(); paintNotes(); logEvent('note_filter', { what, who: nf.who, statuses: nf.statuses.length, cats: nf.cats.length }); };

  // A checklist that stays open while you tick (a dropdown on computers, a sheet on phones).
  function checklist({ anchor, title, options, multi, values, onChange }) {
    document.querySelector('.nf-menu')?.remove();
    const wide = matchMedia('(min-width: 901px)').matches;
    const el = document.createElement(wide ? 'div' : 'dialog');
    el.className = wide ? 'drop-menu nf-menu' : 'dialog sheet nf-menu';
    let picked = [...values];
    const paint = () => {
      const items = options.map((o) => `<button type="button" role="${multi ? 'menuitemcheckbox' : 'menuitemradio'}" aria-checked="${picked.includes(o.value)}" class="nf-opt" data-value="${esc(o.value)}"><span class="nf-box${multi ? '' : ' round'}" aria-hidden="true">${picked.includes(o.value) ? ic('check', 'solo') : ''}</span>${o.html || ''}<span class="nf-opt-label">${esc(o.label)}</span><span class="nf-opt-count">${o.count}</span></button>`).join('');
      el.innerHTML = wide ? `<div role="menu" aria-label="${esc(title)}">${items}</div>`
        : `<div class="dialog-card"><h2>${esc(title)}</h2><div role="menu" aria-label="${esc(title)}" class="nf-sheet-list">${items}</div><button type="button" class="btn primary wide" data-nf-done>Done</button></div>`;
    };
    paint();
    document.body.append(el);
    const close = () => { el.remove(); anchor.setAttribute('aria-expanded', 'false'); document.removeEventListener('click', outside, true); document.removeEventListener('keydown', onKey, true); anchor.focus(); };
    const outside = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) close(); };
    const onKey = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } };
    el.addEventListener('click', (e) => {
      if (e.target.closest('[data-nf-done]') || (!wide && e.target === el)) { close(); return; }
      const b = e.target.closest('[data-value]');
      if (!b) return;
      const v = b.dataset.value;
      picked = multi ? (picked.includes(v) ? picked.filter((x) => x !== v) : [...picked, v]) : [v];
      onChange(picked);
      if (!multi) { close(); return; }
      paint();
      el.querySelector(`[data-value="${CSS.escape(v)}"]`)?.focus();
    });
    anchor.setAttribute('aria-expanded', 'true');
    if (wide) {
      const r = anchor.getBoundingClientRect();
      const w = Math.max(220, r.width);
      el.style.width = `${w}px`;
      el.style.left = `${Math.min(r.left, innerWidth - w - 12)}px`;
      const below = r.bottom + 6;
      el.style.top = `${below + el.offsetHeight > innerHeight - 12 ? Math.max(12, r.top - 6 - el.offsetHeight) : below}px`;
    } else {
      el.showModal();
    }
    setTimeout(() => { document.addEventListener('click', outside, true); document.addEventListener('keydown', onKey, true); });
    el.querySelector('[data-value]')?.focus();
  }

  function paintFilters() {
    const bar = $('[data-note-filters]');
    if (!bar) return;
    const all = visibleNotes();
    // A handful of notes doesn't need filters; but once the row is up it stays while you're on the page, so fixing a
    // note (which takes a note from an earlier take out of the list) doesn't pull the row away mid-task.
    r.filtersShown ||= all.length >= 4 || filtering();
    bar.hidden = !r.filtersShown;
    if (bar.hidden) return;
    const catKeys = schema.noteCategories ? CATEGORIES.map(([k]) => k).filter((k) => all.some((n) => n.category === k)) : [];
    const short = (names) => (names.length <= 2 ? names.join(', ') : `${names.slice(0, 2).join(', ')} +${names.length - 2}`);
    const allWord = 'All';
    const pill = (key, label, value, on) => `<button type="button" class="nf-pill${on ? ' on' : ''}" data-nf-pill="${key}" aria-haspopup="menu" aria-expanded="false"><span class="nf-pill-k">${label}</span><span class="nf-pill-v">${esc(value)}</span>${ic('down', 'solo')}</button>`;
    bar.innerHTML = `<div class="nf-row"><div class="nf-pills">
      ${pill('who', 'Who', nf.who === 'mine' ? 'For you' : allWord, nf.who !== 'all')}
      ${pill('status', 'Status', nf.statuses.length ? short(STATUSES.filter(([k]) => nf.statuses.includes(k)).map(([, l]) => l)) : allWord, nf.statuses.length > 0)}
      ${catKeys.length > 1 ? pill('cat', 'Focus', nf.cats.length ? short(nf.cats.map((k) => catLabel(k))) : allWord, nf.cats.length > 0) : ''}
</div>
      ${filtering() ? '<button type="button" class="nf-pill nf-reset" data-nf-reset aria-label="Clear filters" title="Clear filters">' + ic('x', 'solo') + '</button>' : ''}
      <button type="button" class="nf-pill nf-sort" data-nf-sort aria-haspopup="menu" title="Sort">${ic('sort', 'solo')}<span>${nf.sort === 'new' ? 'Newest' : 'Video order'}</span></button>
    </div>`;
    const count = (swap) => (n) => passes(n, { ...nf, ...swap });
    bar.querySelector('[data-nf-pill="who"]').addEventListener('click', (e) => checklist({
      anchor: e.currentTarget, title: 'Who', multi: false, values: [nf.who],
      options: [['all', allWord], ['mine', 'For you']].map(([v, l]) => ({ value: v, label: l, count: all.filter(count({ who: v })).length })),
      onChange: ([v]) => { nf.who = v; changed('who'); }
    }));
    bar.querySelector('[data-nf-pill="status"]').addEventListener('click', (e) => checklist({
      anchor: e.currentTarget, title: 'Status', multi: true, values: nf.statuses,
      options: STATUSES.map(([v, l]) => ({ value: v, label: l, count: all.filter(count({ statuses: [v] })).length })),
      onChange: (vals) => { nf.statuses = vals; changed('status'); }
    }));
    bar.querySelector('[data-nf-pill="cat"]')?.addEventListener('click', (e) => checklist({
      anchor: e.currentTarget, title: 'Focus area', multi: true, values: nf.cats,
      options: catKeys.map((k) => ({ value: k, label: catLabel(k), html: `<i class="nf-dot" style="background:${catColor(k)}"></i>`, count: all.filter(count({ cats: [k] })).length })),
      onChange: (vals) => { nf.cats = vals; changed('cat'); }
    }));
    bar.querySelector('[data-nf-reset]')?.addEventListener('click', () => { nf.who = 'all'; nf.statuses = []; nf.cats = []; changed('reset'); });
    bar.querySelector('[data-nf-sort]').addEventListener('click', async (e) => {
      const to = await actionSheet({ title: 'Sort', anchor: e.currentTarget, actions: [
        { value: 'time', label: 'Video order', hint: 'As they appear in the video', checked: nf.sort === 'time' },
        { value: 'new', label: 'Newest', hint: 'The latest notes first', checked: nf.sort === 'new' }
      ] });
      if (!to || to === nf.sort) return;
      nf.sort = to;
      saveFilter();
      paintNotes();
      logEvent('note_sort', { sort: to });
    });
  }
  const noteTime = (n) => (n.t_end === null ? fmt(n.t_start) : `${fmt(n.t_start)}–${fmt(n.t_end)}`);
  // "3·5" next to the time when the video has counts (each take keeps its own count 1).
  const takeCountStart = (takeId) => { const t = takes.find((x) => x.id === takeId); return t?.count_start === null || t?.count_start === undefined ? null : Number(t.count_start); };
  // When a note's words last changed, for its "edited" mark (on hover, focus or long press).
  const editedAt = (at) => { const d = new Date(at).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' }); return `Edited ${d}`; };
  const withMentions = (text) => members.reduce((html, m) => html.split(`@${esc(m.name)}`).join(`<span class="mention" role="link" tabindex="0" data-person="${m.user_id}">@${esc(m.name)}</span>`), esc(text))
    .replace(/(^|[\s(])@everyone\b/g, '$1<span class="mention everyone">@everyone</span>');
  // A note's or reply's author, opening their profile (someone who left the project stays plain text).
  const by = (id) => (members.some((m) => m.user_id === id) ? personLink(nameOf(id), id) : `${avatar(nameOf(id), id, 'xs')}${esc(nameOf(id))}`);
  // Every project member who can see a note can mark it fixed or reopen it.
  // Private notes remain limited by the database's can_see_note check.
  const canResolve = (n) => members.some((m) => m.user_id === me.id);
  const canManageNote = (n) => n.author_id === me.id || isOwner;

  function paintNotes() {
    paintFilters();
    const notes = shownNotes();
    const list = $('[data-list]');
    if (!list) return;
    // Keep half-typed replies (and focus) across live refreshes.
    const drafts = Object.fromEntries([...list.querySelectorAll('[data-reply-form]')].map((f) => [f.dataset.replyForm, f.elements.namedItem('reply').value]));
    const focused = document.activeElement?.closest?.('[data-reply-form]')?.dataset.replyForm;
    // An open ⋯ menu stays open when the list refreshes underneath it.
    const menuOpen = list.querySelector('.note-more[open]')?.closest('[data-note]')?.dataset.note;
    queueMicrotask(() => {
      if (menuOpen) { const d = list.querySelector(`[data-note="${menuOpen}"] .note-more`); if (d) d.open = true; }
      for (const [id, value] of Object.entries(drafts)) { const input = list.querySelector(`[data-reply-form="${id}"] input`); if (input && value) input.value = value; }
      if (focused) list.querySelector(`[data-reply-form="${focused}"] input`)?.focus();
    });
    list.innerHTML = notes.length ? notes.map((n) => {
      const agrees = n.note_reactions.length;
      const iAgree = n.note_reactions.some((x) => x.user_id === me.id);
      const looping = r.loop?.id === n.id;
      // Addressed to me (mentioned, or private to me) and still open: "I'm on it" sits beside Reply, so saying
      // you'll fix it is one tap. Everywhere else it stays in ⋯.
      const forMe = n.status === 'open' && n.author_id !== me.id && (n.private_to === me.id || (n.note_mentions || []).some((x) => x.user_id === me.id));
      // Practice it: the note's moment in the choreo video. Beside the note when it's for me and not fixed yet; in ⋯ otherwise.
      const practiceMine = withChoreo && n.status !== 'resolved' && n.author_id !== me.id && (n.private_to === me.id || (n.note_mentions || []).some((x) => x.user_id === me.id));
      const carried = n.take_id !== take.id;
      const from = carried ? `<span class="from" ${n.unaligned ? 'title="Time may be off: this take isn’t lined up with the earlier one yet"' : ''}>from Take ${takeNo[n.take_id]}${n.unaligned ? ' ≈' : ''}</span>` : '';
      // Watching a new take is when fixes get noticed: ask right on the note.
      const ask = carried && n.status !== 'resolved' && canResolve(n) && !r.notYet.has(n.id)
        ? `<div class="fixed-ask"><span>Fixed in Take ${take.number}?</span><button class="ask-btn ok" data-status="resolved" data-id="${n.id}">Yes</button><i aria-hidden="true">·</i><button class="ask-btn" data-notyet="${n.id}">Not yet</button></div>` : '';
      const other = n.private_to ? (n.author_id === me.id ? n.private_to : n.author_id) : null;
      const replies = n.note_replies || [];
      const open = r.openThreads.has(n.id);
      // Like a comment in Frame.io or Google Docs: who and when on top with ✓ to resolve, then the note itself
      // starting at its moment, one quiet line of context, and the rest of the actions when you point at it.
      const count = countAt(n.t_start, r.counts.bpm, n.shifted ? r.counts.start : takeCountStart(n.take_id));
      const meta = [
        n.category ? (canManageNote(n) ? `<button type="button" class="cat-btn" data-category="${n.id}" title="Change focus area" aria-haspopup="menu">${catChip(n.category)}${ic('down', 'solo')}</button>` : catChip(n.category)) : '',
        formationTag(n),
        from,
        n.status === 'practicing' ? '<span class="status s-practicing">Working on it</span>' : '',
      ].filter(Boolean);
      const check = n.status === 'resolved'
        ? `<button class="note-check on" ${canResolve(n) ? `data-status="open" data-id="${n.id}" title="Fixed · Reopen"` : 'disabled title="Fixed"'} aria-label="Fixed. Reopen">${ic('check', 'solo')}</button>`
        : canResolve(n) ? `<button class="note-check" data-status="resolved" data-id="${n.id}" title="Mark as fixed" aria-label="Mark as fixed">${ic('check', 'solo')}</button>` : '';
      return `<article class="note ${n.status === 'resolved' ? 'is-resolved' : ''} ${r.selected === n.id ? 'selected' : ''} ${looping ? 'looping' : ''} ${n.private_to ? 'private' : ''} ${r.nowIds.has(n.id) ? 'now' : ''} ${r.justPinned === n.id ? 'just-pinned' : ''}" data-note="${n.id}">
        ${n.private_to ? `<p class="private-tag" title="Only you and ${esc(nameOf(other))} can see this note and its replies">${ic('lock')}Private · you and ${esc(nameOf(other))}</p>` : ''}
        <div class="note-head"><span class="who">${by(n.author_id)}</span><span class="when">${timeAgo(n.created_at)}${n.edited_at ? ` <span class="edited" tabindex="0" title="${esc(editedAt(n.edited_at))}">· edited</span>` : ''}</span><details class="menu-more note-more"><summary class="note-more-btn" aria-label="More actions">${ic('more', 'solo')}</summary><div class="tabs-more-menu" role="menu">
            ${looping ? '' : `<button type="button" role="menuitem" data-loop="${n.id}">${ic('loop')}${n.t_end === null ? 'Loop ±2s' : 'Loop this part'}</button>`}
            ${withChoreo && !practiceMine ? `<button type="button" role="menuitem" data-practice-note="${n.id}">${ic('play')}Practice with the original</button>` : ''}
            ${n.author_id === me.id ? `<button type="button" role="menuitem" data-edit-note="${n.id}">${ic('pen')}Edit note</button>` : ''}
            <button type="button" role="menuitem" data-copy-note="${n.id}">${ic('link')}Copy link</button>
            ${n.private_to ? '' : `<button type="button" role="menuitem" data-page-note="${n.id}">${ic('file')}Add to a page…</button>`}
            ${n.status === 'open' && !forMe ? `<button type="button" role="menuitem" data-status="practicing" data-id="${n.id}">I’m on it</button>` : ''}
            ${n.status === 'practicing' ? `<button type="button" role="menuitem" data-status="open" data-id="${n.id}">Clear “Working on it”</button>` : ''}
            ${canManageNote(n) ? `<button type="button" role="menuitem" class="danger" data-delete="${n.id}">Delete note</button>` : ''}
          </div></details>${check}</div>
        <p class="note-body"><button class="time-chip" data-seek="${n.id}">${ic(n.t_end === null ? 'at' : 'range')}${noteTime(n)}${count ? `<span class="chip-count" title="Eight ${count.eight}, count ${count.count}">${countLabel(count)}</span>` : ''}${n.sketch ? `<span class="chip-sketch" role="img" title="This note has a sketch on the frame" aria-label="This note has a sketch on the frame">${ic('pen', 'solo')}</span>` : ''}</button> <span class="note-copy">${withMentions(n.body)}</span></p>
        ${meta.length ? `<div class="note-meta">${meta.join('<i aria-hidden="true">·</i>')}</div>` : ''}
        ${ask}
        <div class="note-actions">
          <button class="mini ${open ? 'on' : ''} ${replies.length ? '' : 'quiet'}" data-thread="${n.id}" aria-expanded="${open}">${ic('reply')}${replies.length ? `${replies.length} ${replies.length === 1 ? 'reply' : 'replies'}` : 'Reply'}</button>
          ${n.author_id !== me.id ? `<button class="mini ${iAgree ? 'on' : ''} ${agrees ? '' : 'quiet'}" data-agree="${n.id}" aria-pressed="${iAgree}" aria-label="Agree">${ic('agree', agrees ? '' : 'solo')}${agrees || ''}</button>` : agrees ? `<span class="agrees">${ic('agree')}${agrees}</span>` : ''}
          ${looping ? `<button class="mini on" data-loop="${n.id}" aria-pressed="true">${ic('loop')}Looping</button>` : ''}
          ${forMe ? `<button class="mini on-it" data-status="practicing" data-id="${n.id}" title="Tell the team you’re working on this">${ic('check')}I’m on it</button>` : ''}
          ${practiceMine ? `<button class="mini practice-it" data-practice-note="${n.id}" title="Loop this moment in the choreo video at 0.75×">${ic('loop')}Practice it</button>` : ''}
        </div>
        ${open ? `<div class="thread">
          ${replies.map((rp) => `<div class="reply">${members.some((m) => m.user_id === rp.author_id) ? `<span class="person-link" role="link" tabindex="-1" aria-hidden="true" data-person="${rp.author_id}">${avatar(nameOf(rp.author_id), rp.author_id, 'xs')}</span>` : avatar(nameOf(rp.author_id), rp.author_id, 'xs')}<div><p><b>${members.some((m) => m.user_id === rp.author_id) ? personLink(nameOf(rp.author_id), rp.author_id, { photo: false }) : esc(nameOf(rp.author_id))}</b> <small>${timeAgo(rp.created_at)}</small>${rp.author_id !== me.id ? ` <button type="button" class="reply-to" data-reply-to="${n.id}" data-name="${esc(nameOf(rp.author_id))}">Reply</button>` : ''}</p><p>${withMentions(rp.body)}</p></div>${rp.author_id === me.id || isOwner ? `<button class="mini ghost" data-delete-reply="${rp.id}" data-id="${n.id}" aria-label="Delete reply">${ic('x', 'solo')}</button>` : ''}</div>`).join('')}
          <form class="reply-form" data-reply-form="${n.id}"><div class="mention-menu" data-reply-mentions role="listbox" hidden></div><input name="reply" maxlength="2000" placeholder="${n.private_to ? `Reply to ${esc(nameOf(other))}…` : 'Reply…'}" aria-label="Reply" autocomplete="off" /><button class="btn small" type="submit">Send</button></form>
        </div>` : ''}
      </article>`;
    }).join('') : filtering() && visibleNotes().length ? `<div class="notes-empty"><p><b>No notes match.</b> Try another filter.</p><button type="button" class="btn small" data-nf-clear>Show all notes</button></div>` : `<div class="notes-empty"><p><b>No notes on this take yet.</b> Pause anywhere and say what you see. One short note is enough.</p>
      <div class="starter-chips" role="group" aria-label="Start a note">${starterKeys(members.length <= 1).map((k) => `<button type="button" class="mini" data-starter="${k}">${catChip(k)}</button>`).join('')}</div></div>`;
    list.querySelector('[data-nf-clear]')?.addEventListener('click', () => { nf.who = 'all'; nf.statuses = []; nf.cats = []; saveFilter(); paintNotes(); });
    paintMarkers(notes);
    paintSummary();
  }

  // While the video plays, the notes at this moment light up, and the list follows them
  // unless you're reading or scrolling it yourself.
  function paintNow(t) {
    const ids = visibleNotes().filter((n) => (n.t_end === null ? t >= n.t_start - 0.15 && t < n.t_start + 2 : t >= n.t_start - 0.15 && t <= n.t_end)).map((n) => n.id);
    const key = ids.join();
    if (key === r.nowKey) return;
    r.nowKey = key;
    r.nowIds = new Set(ids);
    const list = $('[data-list]');
    if (!list) return;
    list.querySelectorAll('.note.now').forEach((el) => el.classList.remove('now'));
    ids.forEach((id) => list.querySelector(`[data-note="${id}"]`)?.classList.add('now'));
    const el = ids.length && list.querySelector(`[data-note="${ids[0]}"]`);
    const scrolls = list.scrollHeight > list.clientHeight + 4;
    if (!el || videoEl.paused || !scrolls || list.matches(':hover') || list.contains(document.activeElement) || Date.now() - r.listTouched < 3000) return;
    const box = list.getBoundingClientRect();
    const at = el.getBoundingClientRect();
    if (at.top < box.top || at.bottom > box.bottom) list.scrollBy({ top: at.top - box.top - 8, behavior: 'smooth' });
  }

  function paintSummary() {
    const earlierResolved = r.notes.filter((n) => takeNo[n.take_id] < take.number && n.status === 'resolved').length;
    const open = visibleNotes().filter((n) => n.status !== 'resolved').length;
    // With a single take there is nothing to compare yet, so keep it to the open count.
    // No notes at all: the empty state below says it better than "0 open notes".
    $('[data-summary]').hidden = !visibleNotes().length && takes.length === 1;
    // The first of several takes has nothing earlier to have fixed: just its own open notes.
    const first = !takes.some((t) => t.number < take.number);
    $('[data-summary]').innerHTML = takes.length === 1
      ? `<span class="open">${open} open ${open === 1 ? 'note' : 'notes'}</span>`
      : first
        ? `<b>Take ${take.number}</b> · <span class="open">${open} open ${open === 1 ? 'note' : 'notes'}</span>`
        : `<b>Take ${take.number}</b> · <span class="ok">${ic('check')}${earlierResolved} fixed from earlier takes</span> · <span class="open">${open} still open</span>`;
  }

  function paintMarkers(notes) {
    if (!duration()) return;
    $('[data-markers]').innerHTML = notes.map((n) => n.t_end === null
      ? `<button class="t-pin ${r.selected === n.id ? 'on' : ''}" style="left:${pct(n.t_start)}" data-seek="${n.id}" aria-label="Note at ${noteTime(n)}"></button>`
      : `<button class="t-range ${r.selected === n.id ? 'on' : ''}" style="left:${pct(n.t_start)};width:${pct(Math.min(n.t_end, duration() || n.t_end) - Math.min(n.t_start, duration() || n.t_start))}" data-seek="${n.id}" aria-label="Note from ${noteTime(n)}"></button>`).join('');
  }

  // ---------- Player ----------
  const play = (on) => { if (on) { if (r.drawing) finishSketch(); videoEl.play().catch(() => {}); } else videoEl.pause(); };
  const seek = (sec, { start = false } = {}) => { videoEl.currentTime = Math.max(0, Math.min(sec, duration() || sec)); if (start) play(true); paintPlayer(); };
  function setLoop(note) {
    r.abStart = null;
    if (!note || r.loop?.id === note.id) r.loop = null;
    else {
      r.loop = note.t_end === null ? { id: note.id, start: Math.max(0, note.t_start - 2), end: Math.min(duration(), note.t_start + 2) } : { id: note.id, start: note.t_start, end: note.t_end };
      r.selected = note.id;
      seek(r.loop.start, { start: true });
    }
    paintNotes();
    paintPlayer();
  }
  function paintPlayer() {
    const t = scrub.active ? scrub.at : videoEl.currentTime || 0;
    $$('[data-play]').forEach((b) => { b.innerHTML = ic(videoEl.paused ? 'play' : 'pause', 'solo'); });
    $('[data-player]').classList.toggle('playing', !videoEl.paused);
    $('[data-player]').classList.toggle('mirrored', r.mirror);
    $('[data-mirror]').setAttribute('aria-pressed', String(r.mirror));
    $('[data-speed]').textContent = `${r.speed}×`;
    $('[data-speed]').classList.toggle('on', r.speed !== 1);
    $('[data-time-overlay]').textContent = fmtFine(t);
    $('[data-at]').textContent = fmtFine(t);
    $('[data-at2]').textContent = fmtFine(t);
    $('[data-cur]').textContent = fmt(t);
    $('[data-tfill]').style.width = pct(t);
    $('[data-thead]').style.left = pct(t);
    const loopBar = $('[data-tloop]');
    loopBar.hidden = !r.loop && r.abStart === null;
    if (r.loop) { loopBar.style.left = pct(r.loop.start); loopBar.style.width = pct(r.loop.end - r.loop.start); }
    else if (r.abStart !== null) { loopBar.style.left = pct(Math.min(r.abStart, t)); loopBar.style.width = pct(Math.abs(t - r.abStart)); }
    const ab = $('[data-ab]');
    const abOn = !!r.loop && !r.loop.id;
    // Narrow phones show the icon alone; while waiting for B, a short “B” says what the next tap does.
    ab.innerHTML = ic('loop') + `<span class="ctl-label">${r.abStart !== null ? `Set B · from ${fmt(r.abStart)}` : abOn ? 'A–B on' : 'A–B'}</span>${r.abStart !== null ? '<span class="ctl-short" aria-hidden="true">B</span>' : ''}`;
    ab.setAttribute('aria-pressed', String(r.abStart !== null || abOn));
    // What the button does next, for screen readers too (its visible words shrink to an icon on phones).
    const abLabel = r.abStart !== null ? `Set the loop end (B). Loop starts at ${fmt(r.abStart)}` : abOn ? 'A–B loop on. Tap to stop looping' : 'A–B loop: tap at the start, then at the end';
    if (ab.getAttribute('aria-label') !== abLabel) ab.setAttribute('aria-label', abLabel);
    $('[data-loop-range]').hidden = !(r.mode === 'range' && r.rangeStart !== null && r.rangeEnd !== null);
    // Repainted every frame, so only touch the chip when it changes — replacing it mid-click swallowed the ✕.
    const chip = r.loop ? `${ic('loop')}Looping ${loopSpan(r.loop)} <button type="button" data-clearloop aria-label="Stop looping">${ic('x', 'solo')}</button>` : '';
    if (chip !== r.loopChip) { r.loopChip = chip; $('[data-loopchip]').innerHTML = chip; }
    const draft = $('[data-tdraft]');
    const showDraft = r.mode === 'range' && r.rangeStart !== null;
    draft.hidden = !showDraft;
    if (showDraft) { const end = r.rangeEnd ?? t; draft.style.left = pct(Math.min(r.rangeStart, end)); draft.style.width = pct(Math.abs(end - r.rangeStart)); }
    $('[data-rs]').textContent = r.rangeStart === null ? '—' : fmt(r.rangeStart);
    $('[data-re]').textContent = r.rangeEnd === null ? '—' : fmt(r.rangeEnd);
    paintSketchLayer(t);
    paintNow(t);
    paintCounts(t);
    $('[data-compare]').classList.toggle('mirrored', r.mirror);
  }

  // ---------- Sketches on the frame ----------
  const layer = $('[data-sketch-layer]');
  const placeSketchLayer = () => { placeLayer(layer, videoEl); r.shownKey = ''; };
  // Shows the sketches of notes at this moment (and your unsent one while paused). Repaints only when that set changes.
  function paintSketchLayer(t) {
    if (r.drawing) return;
    const shown = visibleNotes().filter((n) => n.sketch && sketchShowsAt(n, t));
    const pending = r.sketch && videoEl.paused;
    const key = `${shown.map((n) => n.id).join()}|${pending ? r.sketch.length : ''}`;
    if (key === r.shownKey) return;
    r.shownKey = key;
    paintSketches(layer, [...shown.map((n) => n.sketch), ...(pending ? [{ strokes: r.sketch }] : [])]);
  }
  function paintSketchChip() {
    const chip = $('[data-sketch-chip]');
    chip.hidden = !r.sketch;
    chip.innerHTML = r.sketch ? `${ic('pen')}Sketch${r.mode === 'point' ? ` at ${fmtFine(r.sketchAt)}` : ''} <button type="button" data-sketch-remove aria-label="Remove sketch">${ic('x', 'solo')}</button>` : '';
    $('[data-draw]').innerHTML = ic('pen') + (r.sketch ? 'Edit sketch' : 'Draw');
  }
  function startSketch() {
    if (r.drawing) return;
    setComposer(true);
    play(false);
    setLoop(null);
    if (!r.sketch) r.sketchAt = videoEl.currentTime || 0;
    // On phones the open keyboard shrinks the screen and moves the page under the finger: close it first, then bring
    // the frame into view once the screen has settled.
    const typing = document.activeElement?.matches?.('textarea, input');
    if (typing) document.activeElement.blur();
    placeLayer(layer, videoEl);
    $('[data-player]').classList.add('drawing');
    $('[data-player]').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (typing) setTimeout(() => { if (r.drawing) { placeSketchLayer(); paintSketches(layer, [{ strokes: r.drawing.strokes }]); $('[data-player]').scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } }, 350);
    $('[data-sketch-bar]').hidden = false;
    $('[data-draw]').setAttribute('aria-pressed', 'true');
    r.drawing = startDrawing(layer, { tool: () => r.tool, color: () => r.color, mirrored: () => r.mirror });
    if (r.sketch) { r.drawing.strokes.push(...r.sketch); paintSketches(layer, [{ strokes: r.drawing.strokes }]); } else paintSketches(layer, []);
  }
  function finishSketch() {
    if (!r.drawing) return;
    r.sketch = r.drawing.strokes.length ? r.drawing.strokes.map((s) => ({ ...s, pts: [...s.pts] })) : null;
    r.drawing.stop();
    r.drawing = null;
    $('[data-player]').classList.remove('drawing');
    $('[data-sketch-bar]').hidden = true;
    $('[data-draw]').setAttribute('aria-pressed', 'false');
    r.shownKey = '';
    paintSketchChip();
    paintPlayer();
    if (r.sketch) focusInput();
  }
  function dropSketch() {
    if (r.drawing) { r.drawing.stop(); r.drawing = null; $('[data-player]').classList.remove('drawing'); $('[data-sketch-bar]').hidden = true; }
    r.sketch = null;
    r.shownKey = '';
    paintSketchChip();
    paintPlayer();
  }
  $('[data-draw]').addEventListener('click', () => (r.drawing ? finishSketch() : startSketch()));
  $('[data-sketch-chip]').addEventListener('click', (e) => { if (e.target.closest('[data-sketch-remove]')) dropSketch(); });
  $('[data-sketch-bar]').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b || !r.drawing) return;
    if (b.dataset.tool) { r.tool = b.dataset.tool; $$('[data-tool]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }
    if (b.dataset.color) { r.color = b.dataset.color; $$('[data-color]').forEach((x) => x.setAttribute('aria-pressed', String(x === b))); }
    if ('sketchUndo' in b.dataset) r.drawing.undo();
    if ('sketchClear' in b.dataset) r.drawing.clear();
    if ('sketchDone' in b.dataset) finishSketch();
  });
  const onResize = () => { placeSketchLayer(); if (r.drawing) paintSketches(layer, [{ strokes: r.drawing.strokes }]); else paintPlayer(); };
  window.addEventListener('resize', onResize);
  function tick() {
    if (!videoEl.isConnected) return; // left this page before its cleanup was handed over: stop the loop
    // Wrap a hair before the end of the video: a loop that ends where the video ends would otherwise stop there.
    if (r.loop && !videoEl.paused && videoEl.currentTime >= Math.min(r.loop.end, duration() - 0.08)) videoEl.currentTime = r.loop.start;
    if (r.compare.on) follow(videoEl, video2, r.compare.offset, r.speed);
    if (fm.on && fm.mini) fm.mini.update(videoEl.currentTime, !videoEl.paused);
    paintPlayer();
    r.frame = requestAnimationFrame(tick);
  }
  // The video can finish loading after someone has already left this page (Sentry DANCERLY-3): nothing to paint then.
  videoEl.addEventListener('loadedmetadata', () => { if (!videoEl.isConnected) return; $('[data-dur]').textContent = fmt(duration()); placeSketchLayer(); paintEights(); paintNotes(); paintPlayer(); });
  // If it still ran off the end (a slow frame), go round instead of stopping.
  videoEl.addEventListener('ended', () => { if (r.loop && videoEl.isConnected) { videoEl.currentTime = r.loop.start; videoEl.play().catch(() => {}); } });
  videoEl.addEventListener('error', () => { if (videoEl.isConnected) toast('This take couldn’t be played in this browser. Try MP4 (H.264).', 'error'); });
  $$('[data-play]').forEach((b) => b.addEventListener('click', () => play(videoEl.paused)));
  // Clicking anywhere on the picture plays or pauses, like YouTube or Frame.io. Not while drawing a sketch,
  // and not on the controls that sit on top of the video (they do their own thing).
  $('[data-player]').addEventListener('click', (e) => {
    if (r.drawing || e.target.closest('button, a, input, select, [data-sketch-bar], [data-cant-play]')) return;
    play(videoEl.paused);
  });
  // Playback speed: a small menu (like YouTube's), < and > to step, and it's remembered on this device.
  const speedBtn = $('[data-speed]');
  const speedMenu = $('[data-speed-menu]');
  const setSpeed = (s) => {
    r.speed = s;
    videoEl.defaultPlaybackRate = s;
    videoEl.playbackRate = s;
    try { localStorage.setItem(SPEED_KEY, String(s)); } catch {}
    $$('[data-set-speed]', speedMenu).forEach((b) => b.setAttribute('aria-checked', String(Number(b.dataset.setSpeed) === s)));
    paintPlayer();
  };
  const stepSpeed = (dir) => { const i = SPEEDS.indexOf(r.speed) + dir; if (i >= 0 && i < SPEEDS.length) { setSpeed(SPEEDS[i]); toast(r.speed === 1 ? 'Normal speed' : `${r.speed}× speed`); } };
  const closeSpeed = (refocus) => { if (speedMenu.hidden) return; speedMenu.hidden = true; speedBtn.setAttribute('aria-expanded', 'false'); if (refocus) speedBtn.focus(); };
  speedBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!speedMenu.hidden) return closeSpeed(false);
    speedMenu.hidden = false;
    speedBtn.setAttribute('aria-expanded', 'true');
    speedMenu.querySelector('[aria-checked="true"]')?.focus();
  });
  speedMenu.addEventListener('click', (e) => { const b = e.target.closest('[data-set-speed]'); if (b) { setSpeed(Number(b.dataset.setSpeed)); closeSpeed(true); } });
  speedMenu.addEventListener('keydown', (e) => {
    const items = $$('[data-set-speed]', speedMenu);
    const i = items.indexOf(document.activeElement);
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length].focus(); }
    else if (e.key === 'Escape' || e.key === 'Tab') closeSpeed(e.key === 'Escape');
    else return;
    e.preventDefault();
    e.stopPropagation(); // the player's own keys (arrows, Escape) stay out of the menu
  });
  const outside = (e) => { if (!e.target.closest('.speed-wrap')) closeSpeed(false); };
  document.addEventListener('click', outside);
  const toggleMirror = () => { r.mirror = !r.mirror; localStorage.setItem('looproom:mirror', r.mirror ? '1' : '0'); fm.mini?.setView(r.mirror ? 'mirror' : 'audience'); paintPlayer(); };
  $('[data-mirror]').addEventListener('click', toggleMirror);

  // Full screen keeps the whole player (sketches, counts, mirror, loop, timeline) — not just the bare <video>.
  // iPhones can't put a page element in full screen, so there it fills the window instead.
  const playerCol = $('[data-pair]').closest('.player-col');
  const fullBtn = $('[data-full]');
  const fsElement = () => document.fullscreenElement || document.webkitFullscreenElement;
  // Sideways on a phone, full screen fills the screen and the controls float over the video (player-chrome.js).
  const chrome = overlayChrome(playerCol, { playing: () => !videoEl.paused });
  videoEl.addEventListener('play', chrome.sync);
  videoEl.addEventListener('pause', chrome.sync);
  const setFull = (on) => {
    playerCol.classList.toggle('is-full', on);
    document.body.classList.toggle('player-full', on);
    fullBtn.setAttribute('aria-pressed', String(on));
    fullBtn.setAttribute('aria-label', on ? 'Exit full screen' : 'Full screen');
    fullBtn.title = on ? 'Exit full screen (F)' : 'Full screen (F)';
    fullBtn.innerHTML = ic(on ? 'shrink' : 'expand', 'solo');
    requestAnimationFrame(fitFull);
    chrome.sync();
  };
  // In full screen each player is sized to its video's shape, so badges and sketches sit on the picture.
  const pairEl = $('[data-pair]');
  function fitFull() {
    const players = [...pairEl.querySelectorAll('.player')].filter((p) => !p.hidden);
    const on = playerCol.classList.contains('is-full');
    const box = pairEl.getBoundingClientRect();
    const side = players.length > 1 && getComputedStyle(pairEl).gridTemplateColumns.trim().split(/\s+/).length > 1;
    const cw = side ? (box.width - 8) / 2 : box.width;
    const ch = players.length > 1 && !side ? (box.height - 8) / 2 : box.height;
    for (const p of players) {
      if (!on) { p.style.width = ''; p.style.height = ''; continue; }
      const v = p.querySelector('video');
      const ar = (v.videoWidth || 16) / (v.videoHeight || 9);
      const w = Math.max(0, Math.min(cw, ch * ar));
      p.style.width = `${Math.floor(w)}px`; p.style.height = `${Math.floor(w / ar)}px`;
    }
    onResize();
  }
  const fullObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(() => { if (playerCol.classList.contains('is-full')) fitFull(); }) : null;
  fullObserver?.observe(pairEl);
  pairEl.querySelectorAll('video').forEach((v) => v.addEventListener('loadedmetadata', () => { if (playerCol.classList.contains('is-full')) fitFull(); }));
  const toggleFull = async () => {
    if (!playerCol.classList.contains('is-full')) {
      const req = playerCol.requestFullscreen || playerCol.webkitRequestFullscreen;
      if (req) {
        try { await req.call(playerCol); await screen.orientation?.lock?.('landscape').catch(() => {}); } catch { /* falls back to filling the window */ }
      }
      setFull(true);
    } else {
      if (fsElement()) (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {});
      try { screen.orientation?.unlock?.(); } catch { /* not supported */ }
      setFull(false);
    }
  };
  const onFsChange = () => { if (!fsElement() && playerCol.classList.contains('is-full')) setFull(false); };
  document.addEventListener('fullscreenchange', onFsChange);
  document.addEventListener('webkitfullscreenchange', onFsChange);
  fullBtn.addEventListener('click', toggleFull);
  // Free A–B loop: any part of the video, no note needed.
  function loopPart(start, end) {
    r.abStart = null;
    r.loop = { id: null, start: Math.min(start, end), end: Math.max(start, end) };
    seek(r.loop.start, { start: true });
    paintNotes();
    // Replaces "A set at …" in the status line, so it says what's happening now.
    toast(`Looping ${loopSpan(r.loop)}. Tap A–B again to stop.`);
  }
  function abLoop() {
    const t = videoEl.currentTime || 0;
    if (r.loop && !r.loop.id) return setLoop(null);
    if (r.abStart === null) { r.loop = null; r.abStart = t; paintNotes(); paintPlayer(); return toast(`A set at ${fmtFine(t)}. Play or scrub to the end, then tap again.`); }
    if (Math.abs(t - r.abStart) < 0.3) return toast('Move to where the loop should end, then tap again.');
    loopPart(r.abStart, t);
  }
  $('[data-ab]').addEventListener('click', abLoop);
  $('[data-loop-range]').addEventListener('click', () => loopPart(r.rangeStart, r.rangeEnd));

  // ---------- Counts: tempo + count 1 → "eight · count" on the video, the timeline, and every note ----------
  const tapper = tapTempo();
  const countsPanel = $('[data-counts-panel]');
  function paintEights() {
    const layer = $('[data-eights]');
    if (!layer) return; // the page was left while counts were saving
    const starts = r.showCounts ? eightStarts(duration(), r.counts.bpm, r.counts.start) : [];
    layer.innerHTML = starts.map((x, i) => `<i class="t-eight ${i % 4 === 0 ? 'major' : ''}" style="left:${pct(x)}"></i>`).join('');
  }
  function paintCounts(t) {
    const c = r.showCounts ? countAt(t, r.counts.bpm, r.counts.start) : null;
    const key = c ? countLabel(c) : '';
    if (key !== r.countKey) {
      r.countKey = key;
      const badge = $('[data-count-badge]');
      badge.hidden = !c;
      if (c) badge.innerHTML = `<small>Eight ${c.eight}</small><b>${c.count}</b>`;
    }
    if (r.compare.on) {
      const src = r.compare.src;
      const c2 = r.showCounts && src ? countAt(video2.currentTime, src.bpm, src.count_start) : null;
      const badge2 = $('[data-count-badge2]');
      badge2.hidden = !c2;
      const html = c2 ? `<small>Eight ${c2.eight}</small><b>${c2.count}</b>` : '';
      if (badge2.dataset.key !== html) { badge2.dataset.key = html; badge2.innerHTML = html; }
    }
    if (!countsPanel.hidden) $('[data-count-one-at]').textContent = fmtFine(r.countDraft?.start ?? t);
  }
  function openCounts(open = countsPanel.hidden) {
    countsPanel.hidden = !open;
    $('[data-counts-toggle]').setAttribute('aria-pressed', String(open));
    if (open) {
      r.countDraft = { bpm: r.counts.bpm, start: r.counts.start };
      $('[data-bpm]').value = r.counts.bpm ?? '';
      paintCountsHint();
    }
  }
  function paintCountsHint() {
    const d = r.countDraft;
    $('[data-counts-hint]').textContent = !d.bpm ? 'Play the music and tap along, or type the BPM. Then pause on count 1 of the first eight.'
      : d.start === null ? `${d.bpm} BPM. Now pause on count 1 of the first eight and tap “Count 1 is here”.`
      : `${d.bpm} BPM · count 1 at ${fmtFine(d.start)}. Save to show counts for everyone.`;
  }
  function tap() {
    if (countsPanel.hidden) openCounts(true);
    const bpm = tapper.tap();
    const btn = $('[data-tap]');
    btn.classList.remove('pulse'); void btn.offsetWidth; btn.classList.add('pulse');
    if (bpm && bpm >= 40 && bpm <= 240) { r.countDraft.bpm = bpm; $('[data-bpm]').value = bpm; paintCountsHint(); }
  }
  $('[data-counts-toggle]').addEventListener('click', () => openCounts());
  $('[data-tap]').addEventListener('click', tap);
  $('[data-bpm]').addEventListener('input', (e) => { const v = Number(e.target.value); r.countDraft.bpm = v >= 40 && v <= 240 ? Math.round(v * 10) / 10 : null; paintCountsHint(); });
  $('[data-count-one]').addEventListener('click', () => { play(false); r.countDraft.start = Math.round((videoEl.currentTime || 0) * 1000) / 1000; paintCountsHint(); });
  $('[data-counts-show]').addEventListener('change', (e) => {
    r.showCounts = e.target.checked;
    try { localStorage.setItem('looproom:counts', r.showCounts ? '1' : '0'); } catch {}
    r.countKey = '-'; paintEights(); paintNotes(); paintPlayer();
  });
  async function saveCounts(bpm, start) {
    const { error } = await sb.rpc('set_counts', { p_take: take.id, p_bpm: bpm, p_count_start: start });
    if (error) return toast(friendlyError(error), 'error');
    if (!videoEl.isConnected) return; // saved, but the page was left while it saved: nothing on screen to update
    r.counts = { bpm, start };
    take.count_start = start;
    r.countKey = '-';
    paintEights(); paintNotes(); paintPlayer();
    return true;
  }
  $('[data-counts-save]').addEventListener('click', async () => {
    const d = r.countDraft;
    if (!d.bpm) return toast('Set the tempo first — tap along or type the BPM.');
    if (d.start === null) return toast('Pause on count 1 and tap “Count 1 is here”.');
    if (await saveCounts(d.bpm, d.start)) { openCounts(false); toast('Counts saved. Notes now show their count.'); }
  });
  $('[data-counts-clear]').addEventListener('click', async () => {
    if (await saveCounts(null, null)) { openCounts(false); toast('Counts cleared.'); }
  });

  // ---------- Compare: another take, or another video in the project (like the original choreo), side by side ----------
  const video2 = $('[data-video2]');
  async function compareOptions() {
    if (r.compare.options) return r.compare.options;
    const { data: others } = await notChoreo(sb.from('videos').select('id, title, bpm, takes(id, number, storage_path, thumb_path, count_start)')).eq('project_id', projectId).neq('id', videoId).order('created_at', { ascending: false }).limit(50);
    const num = (v) => (v === null || v === undefined ? null : Number(v));
    const own = takes.filter((t) => t.id !== take.id).map((t) => ({ key: t.id, label: `Take ${t.number}`, group: 'this', storage_path: t.storage_path, thumb_path: t.thumb_path, count_start: num(t.count_start), bpm: r.counts.bpm, take: t }));
    const rest = (others || []).filter((v) => v.takes?.length).map((v) => {
      const t = [...v.takes].sort((a, b) => b.number - a.number)[0];
      return { key: t.id, label: v.takes.length > 1 ? `${v.title} · Take ${t.number}` : v.title, group: 'other', storage_path: t.storage_path, thumb_path: t.thumb_path, count_start: num(t.count_start), bpm: num(v.bpm) };
    });
    r.compare.options = [...own, ...rest];
    return r.compare.options;
  }
  function paintCompareOffset() {
    const o = r.compare.offset;
    $('[data-compare-offset]').textContent = r.compare.aligned === 'counts' && Math.abs(o - r.compare.countOffset) < 0.01 ? 'Lined up by count 1'
      : r.compare.aligned === 'music' && Math.abs(o - r.compare.musicOffset) < 0.01 ? 'Lined up by the music'
      : Math.abs(o) < 0.05 ? 'Starts together' : `${o > 0 ? '+' : '−'}${Math.abs(o).toFixed(1)}s`;
  }
  async function loadCompare(key) {
    const src = r.compare.options.find((o) => o.key === key);
    if (!src) return;
    let data;
    try { data = { signedUrl: await takeUrl(src.storage_path) }; } catch (error) { return toast(friendlyError(error), 'error'); }
    r.compare.src = src;
    r.compare.url = data.signedUrl;
    video2.poster = (src.thumb_path && (await thumbUrls([src.thumb_path]).catch(() => ({})))[src.thumb_path]) || '';
    // No thumbnail yet: ask for the first frame, so the other take never starts as a black box.
    video2.src = video2.poster ? data.signedUrl : `${data.signedUrl}#t=0.001`;
    $('[data-compare-label]').textContent = src.label;
    // Same tempo and both have count 1 → line them up count for count.
    const canCount = r.counts.start !== null && src.count_start !== null && src.bpm && r.counts.bpm && Math.abs(src.bpm - r.counts.bpm) < 0.5;
    r.compare.countOffset = canCount ? src.count_start - r.counts.start : null;
    r.compare.offset = canCount ? r.compare.countOffset : 0;
    r.compare.aligned = canCount ? 'counts' : null;
    paintCompareOffset();
  }
  async function openCompare() {
    if (fm.on) closeStage();
    const options = await compareOptions();
    if (!options.length) return toast('Upload another take, or another video to this project, to compare.');
    r.compare.on = true;
    const sel = $('[data-compare-pick]');
    const group = (g, label) => { const items = options.filter((o) => o.group === g); return items.length ? `<optgroup label="${label}">${items.map((o) => `<option value="${o.key}">${esc(o.label)}</option>`).join('')}</optgroup>` : ''; };
    sel.innerHTML = group('this', 'This video') + group('other', 'Other videos');
    const previous = options.find((o) => o.group === 'this' && o.take.number === take.number - 1) || options[0];
    sel.value = previous.key;
    $('[data-pair]').classList.add('comparing');
    $('[data-compare]').hidden = false;
    $('[data-compare-bar]').hidden = false;
    $('[data-compare-toggle]').setAttribute('aria-pressed', 'true');
    await loadCompare(previous.key);
    placeSketchLayer();
  }
  function closeCompare() {
    r.compare.on = false;
    video2.pause();
    video2.removeAttribute('src');
    video2.load();
    $('[data-pair]').classList.remove('comparing');
    $('[data-compare]').hidden = true;
    $('[data-compare-bar]').hidden = true;
    $('[data-compare-toggle]').setAttribute('aria-pressed', 'false');
    placeSketchLayer();
  }
  const toggleCompare = () => (r.compare.on ? closeCompare() : openCompare());
  // Side by side, each pane takes the videos' own shape (the narrower of the two, no taller than 9:10), so landscape
  // takes sit without black bands above and below and phone-shot ones keep their height.
  const fitPair = () => {
    const shapes = [videoEl, video2].map((v) => (v.videoWidth && v.videoHeight ? v.videoWidth / v.videoHeight : 0)).filter(Boolean);
    if (shapes.length) $('[data-pair]').style.setProperty('--pair-ar', String(Math.max(0.9, Math.min(...shapes))));
  };
  [videoEl, video2].forEach((v) => v.addEventListener('loadedmetadata', fitPair));

  // ---------- Formations beside the take ----------
  const fmPane = $('[data-fm-pane]');
  const fmToggle = $('[data-fm-toggle]');
  const FM_KEY = `looproom:review-formations:${projectId}`;
  function paintStagePane() {
    if (fm.shift !== null) {
      if (!fm.mini) {
        fmPane.innerHTML = '<div data-fm-mini></div><p class="fm-mini-tip">Tap a dancer to write them a note.</p>';
        fm.mini = createMini(fmPane.querySelector('[data-fm-mini]'), {
          plan: fm.plan,
          names: Object.fromEntries(members.map((m) => [m.user_id, m.name])),
          me: me.id,
          counts: fm.counts,
          view: r.mirror ? 'mirror' : 'audience',
          href: `/app/p/${projectId}/formations`,
          labels: 'all',
          shift: fm.shift,
          onTap: mentionSpot
        });
      }
      fm.mini.update(videoEl.currentTime, !videoEl.paused);
      return;
    }
    // Not lined up with the choreo video yet: by the music (an uploaded choreo video), or once by hand in Practice.
    const canMusic = Boolean(project.choreo_video_id);
    fmPane.innerHTML = `<div class="fm-mini fm-align">
      <b>Line this take up with the choreo video</b>
      <p>Then the formations follow the take, moment by moment. Once is enough for every take of this video.</p>
      <p class="fm-align-stage" data-fm-stage hidden></p>
      <div class="fm-align-actions">${canMusic ? `<button type="button" class="btn small primary" data-fm-music>${ic('music')}Match by the music</button>` : ''}
        <a class="btn small" href="${practiceHref(projectId, { take: take.id, t: videoEl.currentTime || 0 })}" data-link>${ic('target')}Find it in Practice</a></div>
    </div>`;
    fmPane.querySelector('[data-fm-music]')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      const line = fmPane.querySelector('[data-fm-stage]');
      line.hidden = false;
      try {
        const { data: ct } = await sb.from('takes').select('storage_path').eq('video_id', project.choreo_video_id).is('deleted_at', null).order('number', { ascending: false }).limit(1).maybeSingle();
        const found = ct ? await shiftByMusic(signed.signedUrl, await takeUrl(ct.storage_path), (t) => { line.textContent = t; }) : null;
        if (found === null) { line.textContent = 'Couldn’t match the music. Find it by hand in Practice instead.'; btn.disabled = false; return; }
        saveTakeShift(take.id, choreoKey(project), found, 'music');
        fm.shift = found;
        logEvent('review_formations_align', { source: 'music' });
        paintStagePane();
        paintNotes();
      } catch { line.textContent = 'Couldn’t match the music. Find it by hand in Practice instead.'; btn.disabled = false; }
    });
  }
  function openStage({ remember = true } = {}) {
    if (!fm.ready) return;
    if (r.compare.on) closeCompare();
    fm.on = true;
    fmPane.hidden = false;
    $('[data-pair]').classList.add('with-stage');
    fmToggle.setAttribute('aria-pressed', 'true');
    if (remember) { try { localStorage.setItem(FM_KEY, '1'); } catch {} }
    paintStagePane();
    placeSketchLayer();
  }
  function closeStage({ remember = true } = {}) {
    fm.on = false;
    fmPane.hidden = true;
    $('[data-pair]').classList.remove('with-stage');
    fmToggle.setAttribute('aria-pressed', 'false');
    if (remember) { try { localStorage.setItem(FM_KEY, '0'); } catch {} }
    placeSketchLayer();
  }
  const toggleStage = () => { if (!fm.ready) return; if (fm.on) closeStage(); else { openStage(); logEvent('review_formations_open', { aligned: fm.shift !== null }); } };
  fmToggle.addEventListener('click', toggleStage);
  // Tap a dancer: a note to them about formations, at this moment.
  function mentionSpot(spot) {
    if (!spot) return;
    play(false);
    const member = spot.member_id && members.find((m) => m.user_id === spot.member_id);
    const who = member ? `@${member.name}` : (spot.name || `Spot ${spot.number}`);
    $('[data-composer-open]')?.click();
    if (!input.value.trim()) {
      const word = catLabel('formation');
      if (schema.noteCategories) r.starter = { key: 'formation', prefix: `${word}:` };
      input.value = `${word}: ${who} `;
    } else if (!input.value.includes(who)) input.value = `${input.value.replace(/\s*$/, ' ')}${who} `;
    input.dispatchEvent(new Event('input'));
    focusInput();
    input.setSelectionRange(input.value.length, input.value.length);
  }
  // Load the plan and how this take lines up, without holding up the page.
  if (schema.formations && (project.choreo_video_id || project.choreo_youtube)) {
    Promise.all([loadPlan(projectId), schema.choreoAlign ? loadTakeShift(take.id, choreoKey(project)) : { shift: null }]).then(async ([plan, { shift }]) => {
      if (!videoEl.isConnected || !onChoreoClock(plan, true)) return;
      fm.plan = plan;
      fm.shift = shift;
      // Counts for "in 3 counts": the choreo video's.
      if (project.choreo_youtube) fm.counts = project.choreo_bpm && project.choreo_count_start != null ? { bpm: Number(project.choreo_bpm), start: Number(project.choreo_count_start) } : null;
      else {
        const { data: cv } = await sb.from('videos').select('bpm, takes(count_start, number)').eq('id', project.choreo_video_id).maybeSingle();
        const ct = (cv?.takes || []).sort((a, b) => b.number - a.number)[0];
        fm.counts = cv?.bpm && ct?.count_start != null ? { bpm: Number(cv.bpm), start: Number(ct.count_start) } : null;
      }
      fm.ready = true;
      fmToggle.hidden = false;
      let wanted = null;
      try { wanted = localStorage.getItem(FM_KEY); } catch {}
      // Open by default when it can show something and you have a spot; after that, as you left it.
      const mySpot = plan.spots.some((x) => x.member_id === me.id);
      if (wanted === '1' || (wanted === null && shift !== null && mySpot && matchMedia('(min-width: 901px)').matches)) openStage({ remember: false });
      paintNotes();
    }).catch(() => {});
  }
  $('[data-compare-toggle]').addEventListener('click', toggleCompare);
  $('[data-compare-close]').addEventListener('click', closeCompare);
  $('[data-compare-pick]').addEventListener('change', (e) => loadCompare(e.target.value));
  $$('[data-nudge]').forEach((b) => b.addEventListener('click', () => { r.compare.offset = Math.round((r.compare.offset + Number(b.dataset.nudge)) * 10) / 10; paintCompareOffset(); }));
  $('[data-sync-music]').addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    const label = btn.textContent;
    btn.disabled = true;
    try {
      const offset = await offsetByMusic(signed.signedUrl, r.compare.url, (stage) => { btn.textContent = stage; });
      if (offset === null) return toast('Couldn’t find the same music in both videos. Line them up with −0.1s / +0.1s.');
      r.compare.offset = Math.round(offset * 100) / 100;
      r.compare.musicOffset = r.compare.offset;
      r.compare.aligned = 'music';
      paintCompareOffset();
      // A take of this video without counts gets them for free from the match.
      const src = r.compare.src;
      if (src.group === 'this' && src.count_start === null && r.counts.start !== null && r.counts.bpm) {
        const start = Math.round((r.counts.start + offset) * 1000) / 1000;
        if (start >= 0 && !(await sb.rpc('set_counts', { p_take: src.key, p_bpm: r.counts.bpm, p_count_start: start })).error) { src.count_start = start; src.take.count_start = start; paintNotes(); }
      }
      toast('Lined up by the music.');
    } catch {
      toast('This browser couldn’t read the audio. Line them up with −0.1s / +0.1s.', 'error');
    } finally {
      btn.disabled = false;
      btn.textContent = label;
    }
  });
  $('[data-loopchip]').addEventListener('click', (e) => { if (e.target.closest('[data-clearloop]')) setLoop(null); });
  // Scrubbing: press anywhere on the bar and drag (mouse or finger). Playback pauses while dragging and resumes after.
  const track = $('[data-track]');
  const scrub = { active: false, resume: false, frame: 0, at: 0 };
  const timeAt = (x) => { const box = track.getBoundingClientRect(); return Math.max(0, Math.min(1, (x - box.left) / box.width)) * duration(); };
  const applyScrub = () => {
    scrub.frame = 0;
    if (videoEl.fastSeek && scrub.active) videoEl.fastSeek(scrub.at); else videoEl.currentTime = scrub.at;
    paintPlayer();
  };
  track.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || e.target.closest('[data-seek]') || !duration()) return;
    e.preventDefault();
    try { track.setPointerCapture(e.pointerId); } catch {}
    scrub.active = true;
    scrub.resume = !videoEl.paused;
    videoEl.pause();
    track.classList.add('scrubbing');
    scrub.at = timeAt(e.clientX);
    applyScrub();
  });
  track.addEventListener('pointermove', (e) => {
    if (!scrub.active) return;
    scrub.at = timeAt(e.clientX);
    // Show the new position right away; the video catches up once per frame.
    $('[data-tfill]').style.width = pct(scrub.at);
    $('[data-thead]').style.left = pct(scrub.at);
    $('[data-cur]').textContent = fmt(scrub.at);
    if (!scrub.frame) scrub.frame = requestAnimationFrame(applyScrub);
  });
  const endScrub = (e) => {
    if (!scrub.active) return;
    scrub.active = false;
    track.classList.remove('scrubbing');
    if (e?.clientX !== undefined && e.type === 'pointerup') scrub.at = timeAt(e.clientX);
    cancelAnimationFrame(scrub.frame);
    scrub.frame = 0;
    videoEl.currentTime = scrub.at; // exact frame at release
    paintPlayer();
    if (scrub.resume) play(true);
  };
  track.addEventListener('pointerup', endScrub);
  track.addEventListener('pointercancel', endScrub);

  // ---------- Note actions (one delegated listener) ----------
  async function onClick(e) {
    const fmNote = e.target.closest('[data-fm-note]');
    if (fmNote) {
      const n = r.notes.find((x) => x.id === fmNote.dataset.fmNote);
      if (n) { play(false); videoEl.currentTime = Number(n.t_start); }
      if (!fm.on) openStage();
      return;
    }
    const replyTo = e.target.closest('[data-reply-to]');
    if (replyTo) {
      const field = view.querySelector(`[data-reply-form="${replyTo.dataset.replyTo}"] input`);
      const tag = `@${replyTo.dataset.name}`;
      if (field && !field.value.includes(tag)) field.value = `${tag} ${field.value.trimStart()}`;
      field?.focus();
      if (field) field.selectionStart = field.selectionEnd = field.value.length;
      return;
    }
    if (e.target.closest('.thread input, .reply-form')) return;
    const notYet = e.target.closest('[data-notyet]');
    if (notYet) {
      r.notYet.add(notYet.dataset.notyet);
      try { localStorage.setItem(`looproom:notYet:${take.id}`, JSON.stringify([...r.notYet])); } catch {}
      return paintNotes();
    }
    const starter = e.target.closest('[data-starter]');
    if (starter) {
      // Start the note with the topic; the moment is wherever the video is paused now.
      play(false);
      const word = catLabel(starter.dataset.starter);
      r.starter = { key: starter.dataset.starter, prefix: `${word}:` };
      // Keep what's written: only the topic at the start is added, or swapped for another.
      const rest = CATEGORIES.map((c) => `${catLabel(c[0])}:`).reduce((t, pre) => (t.startsWith(pre) ? t.slice(pre.length) : t), input.value).replace(/^\s+/, '');
      $('[data-composer-open]')?.click();
      input.value = `${word}: ${rest}`;
      input.dispatchEvent(new Event('input'));
      focusInput();
      input.setSelectionRange(input.value.length, input.value.length);
      return;
    }
    const catBtn = e.target.closest('[data-category]');
    if (catBtn) {
      const n = r.notes.find((x) => x.id === catBtn.dataset.category);
      const picked = await actionSheet({ title: 'Focus area', anchor: catBtn, actions: CATEGORIES.map(([k]) => ({ value: k, label: catLabel(k), hint: catHint(k), color: catColor(k), checked: k === n.category })) });
      if (!picked || picked === n.category) return;
      const before = n.category;
      n.category = picked;
      paintNotes();
      const { error } = await sb.rpc('set_note_category', { p_note: n.id, p_category: picked });
      if (error) { n.category = before; paintNotes(); toast(friendlyError(error), 'error'); }
      return;
    }
    // Picking from a note's ⋯ menu closes it.
    const menuItem = e.target.closest('.note-more [role=menuitem]');
    if (menuItem) menuItem.closest('details').open = false;
    const el = e.target.closest('[data-seek],[data-loop],[data-agree],[data-status],[data-delete],[data-edit-note],[data-copy-note],[data-page-note],[data-thread],[data-delete-reply],[data-note],[data-practice-note]');
    if (!el || !view.contains(el)) return;
    const id = el.dataset.seek || el.dataset.loop || el.dataset.agree || el.dataset.id || el.dataset.delete || el.dataset.editNote || el.dataset.copyNote || el.dataset.pageNote || el.dataset.thread || el.dataset.note || el.dataset.practiceNote;
    const note = r.notes.find((n) => n.id === id);
    if (!note) return;
    if (el.dataset.thread) {
      if (r.openThreads.has(id)) r.openThreads.delete(id); else r.openThreads.add(id);
      paintNotes();
      if (r.openThreads.has(id)) view.querySelector(`[data-reply-form="${id}"] input`)?.focus();
      return;
    }
    if (el.dataset.deleteReply) {
      const sure = await dialog({ title: 'Delete this reply?', body: 'It disappears for everyone who can see this note.', confirm: 'Delete', danger: true });
      if (!sure) return;
      const { error } = await sb.from('note_replies').delete().eq('id', el.dataset.deleteReply);
      if (error) return toast(friendlyError(error), 'error');
      return loadNotes();
    }
    const goTo = () => {
      r.selected = id;
      // A sketch note stops on its frame so the drawing can be read; others play from just before.
      if (note.sketch) { play(false); seek(note.t_start); } else seek(note.t_end === null ? Math.max(0, note.t_start - 1) : note.t_start, { start: true });
      paintNotes();
      // On phones the player stays pinned on top: a card tapped while half under it comes fully into view
      // (its time and author included). scroll-margin-top accounts for the player's height.
      // A card taller than the space left under the player stays put with 'nearest': bring its top in instead.
      const card = view.querySelector(`[data-note="${id}"]`);
      if (card) {
        const top = card.getBoundingClientRect().top;
        const margin = parseFloat(getComputedStyle(card).scrollMarginTop) || 0;
        card.scrollIntoView({ block: top < margin ? 'start' : 'nearest', behavior: 'smooth' });
      }
    };
    if (el.dataset.seek) return goTo();
    if (el.dataset.loop) return setLoop(note);
    if (el.dataset.practiceNote) {
      el.closest('details')?.removeAttribute('open');
      play(false);
      logEvent('note_practice_tap', { mine: el.classList.contains('practice-it') });
      return navigate(practiceHref(projectId, { take: take.id, t: note.t_start, end: note.t_end, note: note.id }));
    }
    if (el.dataset.editNote || el.dataset.copyNote) el.closest('details')?.removeAttribute('open');
    if (el.dataset.editNote) {
      const got = await dialog({ title: 'Edit note', fields: [{ name: 'body', label: 'Note', type: 'textarea', value: note.body, required: true, max: 2000 }], confirm: 'Save' });
      if (!got || got.body === note.body) return;
      const { error } = await sb.from('notes').update({ body: got.body }).eq('id', id);
      if (error) return toast(friendlyError(error), 'error');
      toast('Note updated.');
      return loadNotes();
    }
    if (el.dataset.pageNote) {
      el.closest('details')?.removeAttribute('open');
      const n = takes.find((t) => t.id === note.take_id)?.number;
      const t = Math.floor(Number(note.t_start));
      logEvent('page_add_from_note');
      return addToPage(projectId, { ref: `video/${videoId}?${n ? `take=${n}&` : ''}t=${t}&note=${note.id}`, text: [video.title, n && `Take ${n}`, fmt(t)].filter(Boolean).join(' · '), body: note.body, anchor: el.closest('.note-more')?.querySelector('summary') });
    }
    if (el.dataset.copyNote) {
      // Opens this video at this note, for anyone in the project (the page already handles ?note=).
      const n = takes.find((t) => t.id === note.take_id)?.number;
      const url = `${location.origin}/app/p/${projectId}/v/${videoId}?${n ? `take=${n}&` : ''}note=${id}`;
      try { await navigator.clipboard.writeText(url); toast('Link copied. Anyone in the project can open it.'); }
      catch { await dialog({ title: 'Copy this link', fields: [{ name: 'url', label: 'Link', value: url, max: 400 }], confirm: 'Done' }); }
      return;
    }
    if (el.dataset.agree) {
      const mine = note.note_reactions.some((x) => x.user_id === me.id);
      const { error } = mine
        ? await sb.from('note_reactions').delete().eq('note_id', id).eq('user_id', me.id)
        : await sb.from('note_reactions').insert({ note_id: id });
      if (error) return toast(friendlyError(error), 'error');
      return loadNotes();
    }
    if (el.dataset.status) {
      const to = el.dataset.status, from = note.status;
      const { error } = await sb.rpc('set_note_status', { p_note: id, p_status: to });
      if (error) return toast(friendlyError(error), 'error');
      // Fixing a note or "I'm on it" can be undone right there, like Gmail and Linear: back to how it was.
      // (Reopening and clearing are themselves the undo, so they don't offer one.)
      const undo = to === 'resolved' || to === 'practicing' ? { label: 'Undo', run: async () => {
        const { error: again } = await sb.rpc('set_note_status', { p_note: id, p_status: from });
        if (again) return toast(friendlyError(again), 'error');
        toast(to === 'resolved' ? 'Note reopened.' : '“Working on it” cleared.');
        loadNotes();
      } } : null;
      toast(to === 'resolved' ? `Marked fixed · ${noteTime(note)}` : to === 'practicing' ? 'Marked as working on it.' : from === 'practicing' ? '“Working on it” cleared.' : 'Note reopened.', 'info', undo);
      await loadNotes();
      const stillFixed = () => view.isConnected && r.notes.find((n) => n.id === id)?.status === 'resolved';
      // The loop closing for the first time: a teammate's note, fixed (in a new take, or right on this one: many
      // teams fix it at practice and tick it). That's what dancerly is for, so it gets its moment, once per person,
      // after Undo has had its 8 seconds. Your own note on your own video doesn't count.
      const noteTakeRow = takes.find((t) => t.id === note.take_id);
      const noteTake = noteTakeRow?.number;
      const latestNo = Math.max(...takes.map((t) => t.number));
      const firstLoop = to === 'resolved' && !project.is_sample && noteTakeRow && note.author_id !== noteTakeRow.uploaded_by && !seen('first_fix_loop');
      if (firstLoop) {
        setTimeout(async () => {
          if (!stillFixed() || seen('first_fix_loop')) return;
          markSeen('first_fix_loop');
          logEvent('first_fix_loop', { own_note: note.author_id === me.id, new_take: latestNo > noteTake });
          const writer = note.author_id === me.id ? null : nameOf(note.author_id)?.split(' ')[0];
          await dialog({
            title: 'Your team’s first fix',
            body: `<span>${note.author_id === me.id ? `Your note on ${esc(nameOf(noteTakeRow.uploaded_by).split(' ')[0])}’s take` : `${esc(writer || 'A teammate')}’s note`}${latestNo > noteTake ? `, from Take ${noteTake}, fixed by Take ${latestNo}.` : ', marked fixed.'} That’s the whole idea: feedback that lands, and practice that shows it.${writer ? ` ${esc(writer)} will hear that their note landed.` : ''}</span>`,
            confirm: 'Nice',
            cancel: null
          });
        }, 8000);
        return;
      }
      // The last open note on this video just got fixed: offer a progress card, once, after Undo has had its
      // moment (8 seconds), and only if it's still fixed.
      if (to === 'resolved' && !r.notes.some((n) => !n.private_to && n.status !== 'resolved')) {
        setTimeout(() => { if (stillFixed()) celebrate({ projectId, videoId }); }, 8000);
      }
      return;
    }
    if (el.dataset.delete) {
      const sure = await dialog({ title: 'Delete this note?', body: 'It disappears for everyone on the project.', confirm: 'Delete', danger: true });
      if (!sure) return;
      const { error } = await sb.from('notes').delete().eq('id', id);
      if (error) return toast(friendlyError(error), 'error');
      return loadNotes();
    }
    // Anywhere else on a note goes to its moment, as in Frame.io: not its controls, names, the reply box, or while
    // selecting its text to copy. The time chip stays the keyboard way in.
    // "Edited" tells when on tap too (phones have no hover).
    const edited = e.target.closest('.edited');
    if (edited) return toast(edited.title);
    if (e.target.closest('button, a, summary, details, input, textarea, select, form, [data-person], .fixed-ask')) return;
    if (String(getSelection?.() || '').trim()) return;
    goTo();
  }
  view.addEventListener('click', onClick);
  // A note's ⋯ menu opens next to its button, above the scrolling list (which would cut it off), and upward
  // when there's no room below. Scrolling closes it, as Notion's and Slack's menus do.
  view.addEventListener('toggle', (e) => {
    const d = e.target;
    if (!d.matches?.('.note-more') || !d.open) return;
    const menu = d.querySelector('.tabs-more-menu');
    const at = d.querySelector('summary').getBoundingClientRect();
    const h = menu.offsetHeight, w = menu.offsetWidth;
    const below = at.bottom + 4 + h <= innerHeight - 8;
    menu.style.top = `${below ? at.bottom + 4 : Math.max(8, at.top - 4 - h)}px`;
    menu.style.left = `${Math.min(Math.max(8, at.right - w), innerWidth - w - 8)}px`;
  }, true);
  const closeNoteMenus = (e) => {
    if (e.target.closest?.('.note-more .tabs-more-menu')) return;
    view.querySelectorAll('.note-more[open]').forEach((d) => { d.open = false; });
  };
  // The page scrolling (phones) or a click elsewhere closes it too; these stop once the page is left.
  const away = (e) => {
    if (!view.isConnected) { document.removeEventListener('click', away); removeEventListener('scroll', away, true); return; }
    if (e.type === 'click' ? !e.target.closest('.note-more') : true) closeNoteMenus(e);
  };
  document.addEventListener('click', away);
  addEventListener('scroll', away, true);

  // Replies: one line, Enter sends. Private threads stay between the two people (enforced by the database).
  async function onReply(e) {
    const form = e.target.closest('[data-reply-form]');
    if (!form) return;
    e.preventDefault();
    const field = form.elements.namedItem('reply');
    const body = field.value.trim();
    if (!body) return field.focus();
    field.disabled = true;
    const { data: reply, error } = await sb.from('note_replies').insert({ note_id: form.dataset.replyForm, body }).select('id').single();
    field.disabled = false;
    if (error) return toast(friendlyError(error), 'error');
    const mentioned = members.filter((m) => m.user_id !== me.id && body.includes(`@${m.name}`)).map((m) => m.user_id);
    if (mentioned.length && reply) sb.rpc('mention_in_reply', { p_reply: reply.id, p_users: mentioned }).then(() => {}, () => {});
    field.value = '';
    await loadNotes();
    view.querySelector(`[data-reply-form="${form.dataset.replyForm}"] input`)?.focus();
  }
  view.addEventListener('submit', onReply);

  // ---------- Composer: a moment or a range, @mentions, no labels ----------
  const input = $('[data-input]');
  // A note being written survives leaving the page (a back swipe, a notification) until it's posted.
  const DRAFT_KEY = `dancerly:draft:${videoId}`;
  // Folded (phones), the bar shows the unfinished note instead of "Add a note", so it isn't forgotten.
  const paintFold = () => { const lbl = $('[data-co-label]'); if (!lbl) return; const v = input.value.trim(); lbl.textContent = v || 'Add a note'; lbl.classList.toggle('is-draft', Boolean(v)); };
  try { const saved = sessionStorage.getItem(DRAFT_KEY); if (saved && !input.value) input.value = saved; } catch {}
  paintFold();
  input.addEventListener('input', () => { paintFold(); try { if (input.value.trim()) sessionStorage.setItem(DRAFT_KEY, input.value); else sessionStorage.removeItem(DRAFT_KEY); } catch {} });
  function setMode(mode) {
    r.mode = mode;
    if (mode === 'range' && r.rangeStart === null) { r.rangeStart = videoEl.currentTime || 0; r.rangeEnd = null; }
    if (mode === 'point') { r.rangeStart = null; r.rangeEnd = null; }
    $$('[data-mode]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.mode === mode)));
    $('[data-range]').hidden = mode !== 'range';
    paintSketchChip();
    paintPlayer();
  }
  function mark(which) {
    setComposer(true);
    const t = videoEl.currentTime || 0;
    if (r.mode !== 'range') setMode('range');
    if (which === 'start') { r.rangeStart = t; if (r.rangeEnd !== null && r.rangeEnd <= t) r.rangeEnd = null; }
    else if (r.rangeStart === null || t <= r.rangeStart) return toast('Set the end after the start.');
    else r.rangeEnd = t;
    paintPlayer();
  }
  $$('[data-mode]').forEach((b) => b.addEventListener('click', () => setMode(b.dataset.mode)));
  $$('[data-mark]').forEach((b) => b.addEventListener('click', () => mark(b.dataset.mark)));

  // The @name being typed, if any. A name already finished ("@Jordan Lee ") isn't one: Enter then sends.
  const mentionMatch = (field = input) => {
    const m = field.value.slice(0, field.selectionStart).match(/@([^@\n]{0,30})$/);
    return m && /\s$/.test(m[1]) && (m[1].startsWith('everyone ') || members.some((x) => m[1].startsWith(`${x.name} `))) ? null : m;
  };
  // `only`: in a private thread, just the two people in it.
  function paintMentions(field = input, menu = $('[data-mentions]'), only = null) {
    const m = mentionMatch(field);
    const options = m ? rankMentions(m[1], only) : [];
    // @everyone: everyone else in the project, as Slack's @channel. Not in replies or private notes.
    const others = members.filter((x) => x.user_id !== me.id).length;
    const typed = m ? m[1].trim().toLowerCase() : '';
    const everyone = Boolean(m) && field === input && !$('[data-visibility]')?.value && others >= 2 && (!typed || 'everyone'.startsWith(typed) || 'all'.startsWith(typed));
    // Typed a name that isn't on the project (or there's nobody else yet): offer the invite link right there.
    const missing = field === input && Boolean(m) && !project.is_sample && (m[1].trim().length >= 2 || members.length === 1) && !options.length;
    const invite = missing && !everyone;
    menu.hidden = !options.length && !invite && !everyone;
    // Typing a name puts that person first; an empty @ or "@ev" puts everyone first.
    const everyoneFirst = everyone && (!typed || !options.length);
    menu.innerHTML = `<span class="menu-label">People on ${esc(project.title)}</span>${everyone ? `<button type="button" role="option" class="${everyoneFirst ? 'active' : ''}" data-pick="everyone"><span class="avatar xs everyone-av" aria-hidden="true">@</span>everyone<small>Notify all ${others} people</small></button>` : ''}${options.map((x, i) => `<button type="button" role="option" class="${i === 0 && !everyoneFirst ? 'active' : ''}" data-pick="${esc(x.name)}">${avatar(x.name, x.user_id, 'xs')}${esc(x.name)}<small>${x.role === 'owner' ? 'Owner' : 'Member'}</small></button>`).join('')}${invite ? '<button type="button" class="mention-invite" data-invite-copy="mention"><b>Not in this project yet?</b><small>Copy the invite link. Once they join, you can @mention them.</small></button>' : ''}`;
    $$('[data-pick]', menu).forEach((b) => b.addEventListener('mousedown', (e) => { e.preventDefault(); pick(b.dataset.pick, field, menu, only); }));
    $$('[data-invite-copy]', menu).forEach((b) => b.addEventListener('mousedown', (e) => { e.preventDefault(); menu.hidden = true; copyInvite(projectId, 'mention'); }));
  }
  // Who to suggest after @: best name match first (start of name, start of a word, anywhere, then loose letters),
  // nudged by who you mention often and who is active on this video.
  const RECENT_KEY = 'looproom:recentMentions';
  const recentMentions = () => { try { return JSON.parse(localStorage.getItem(RECENT_KEY)) || []; } catch { return []; } };
  function rankMentions(query, only = null) {
    const q = query.trim().toLowerCase();
    const recent = recentMentions();
    const active = new Map();
    const touch = (id, at) => { if (id && (!active.has(id) || active.get(id) < at)) active.set(id, at); };
    for (const n of r.notes) { touch(n.author_id, n.created_at); for (const rp of n.note_replies || []) touch(rp.author_id, rp.created_at); }
    const byActivity = [...active.entries()].sort((a, b) => b[1].localeCompare(a[1])).map(([id]) => id);
    const match = (name) => {
      const n = name.toLowerCase();
      if (!q) return 1;
      if (n.startsWith(q)) return 100;
      if (n.split(/\s+/).some((w) => w.startsWith(q))) return 80;
      if (n.includes(q)) return 50;
      let i = 0;
      for (const ch of n) if (ch === q[i]) i += 1;
      return i === q.length ? 20 : 0;
    };
    return members
      .filter((x) => x.user_id !== me.id && (!only || only.includes(x.user_id)))
      .map((x) => {
        const score = match(x.name);
        const ri = recent.indexOf(x.user_id);
        const ai = byActivity.indexOf(x.user_id);
        const bonus = (ri >= 0 ? 30 - ri * 3 : 0) + (x.user_id === take.uploaded_by ? 20 : 0) + (ai >= 0 ? Math.max(0, 15 - ai * 3) : 0);
        return { x, score, rank: score ? score + bonus : 0 };
      })
      .filter((o) => o.score)
      .sort((a, b) => b.rank - a.rank || a.x.name.localeCompare(b.x.name))
      .slice(0, 6)
      .map((o) => o.x);
  }
  function pick(name, field = input, menu = $('[data-mentions]'), only = null) {
    const m = mentionMatch(field);
    if (!m) return;
    const person = members.find((x) => x.name === name);
    if (person) try { localStorage.setItem(RECENT_KEY, JSON.stringify([person.user_id, ...recentMentions().filter((id) => id !== person.user_id)].slice(0, 10))); } catch {}
    const caret = field.selectionStart;
    const start = caret - m[0].length;
    field.value = `${field.value.slice(0, start)}@${name} ${field.value.slice(caret)}`;
    field.selectionStart = field.selectionEnd = start + name.length + 2;
    field.focus();
    paintMentions(field, menu, only);
  }
  // Arrow keys move through the @ menu, Enter or Tab picks, Escape closes it. True when the key was used.
  function mentionKeys(e, field, menu, only) {
    if (menu.hidden || !$('[data-pick]', menu)) return false;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const items = $$('[data-pick]', menu);
      const i = items.findIndex((b) => b.classList.contains('active'));
      const next = items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length];
      items.forEach((b) => b.classList.toggle('active', b === next));
      return true;
    }
    if (e.key === 'Enter' && !isEnter(e)) return true; // a Korean/Japanese IME is finishing a word
    if ((e.key === 'Enter' || e.key === 'Tab') && $('[data-pick].active', menu)) { e.preventDefault(); pick($('[data-pick].active', menu).dataset.pick, field, menu, only); return true; }
    if (e.key === 'Escape') { e.preventDefault(); menu.hidden = true; return true; }
    return false;
  }
  // Reply fields: the same @ menu, above the field.
  const replyMentions = (field) => {
    const form = field.closest('[data-reply-form]');
    const n = r.notes.find((x) => x.id === form.dataset.replyForm);
    return [$('[data-reply-mentions]', form), n?.private_to ? [n.author_id, n.private_to] : null];
  };
  view.addEventListener('input', (e) => {
    const field = e.target.closest?.('[data-reply-form] input');
    if (field) paintMentions(field, ...replyMentions(field));
  });
  view.addEventListener('keydown', (e) => {
    const field = e.target.closest?.('[data-reply-form] input');
    if (field) mentionKeys(e, field, ...replyMentions(field));
  });
  view.addEventListener('focusout', (e) => {
    const field = e.target.closest?.('[data-reply-form] input');
    if (field) setTimeout(() => { const [menu] = replyMentions(field); if (menu) menu.hidden = true; }, 150);
  });
  input.addEventListener('focus', () => { play(false); setComposer(true); });
  // On phones the composer is a bar fixed to the bottom of the screen: tap it to open, and it folds away
  // again once the note is pinned (or you leave it empty). On wider screens it's always open.
  const composer = $('[data-composer]');
  function setComposer(open) { composer.classList.toggle('open', open); }
  // The note box is folded into one line until it's used; anything that puts the cursor there opens it first.
  function focusInput() { setComposer(true); input.focus(); }
  $('[data-composer-open]').addEventListener('click', focusInput);
  composer.addEventListener('focusout', () => setTimeout(() => {
    if (!composer.contains(document.activeElement) && !input.value.trim() && !r.sketch && !r.drawing && r.mode === 'point') setComposer(false);
  }, 150));
  // Keep that bar above the on-screen keyboard (iOS doesn't move fixed elements for it).
  const vv = window.visualViewport;
  const onViewport = () => composer.style.setProperty('--kb', `${Math.max(0, Math.round(innerHeight - vv.height - vv.offsetTop))}px`);
  vv?.addEventListener('resize', onViewport);
  vv?.addEventListener('scroll', onViewport);
  // How tall the pinned video is on phones, so a note scrolled into view isn't hidden under it.
  const stickObserver = typeof ResizeObserver === 'function' ? new ResizeObserver(([entry]) => view.style.setProperty('--stick-h', `${Math.round(entry.contentRect.height)}px`)) : null;
  stickObserver?.observe($('.player-col', view));
  // Reading or scrolling the list yourself pauses its follow-along for a few seconds.
  const touchList = () => { r.listTouched = Date.now(); };
  ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach((ev) => $('[data-list]').addEventListener(ev, touchList, { passive: true }));
  input.addEventListener('input', () => paintMentions()); // not the event: paintMentions' first argument is the field
  input.addEventListener('keydown', (e) => {
    const menu = $('[data-mentions]');
    if (mentionKeys(e, input, menu, null)) return;
    if (e.key === 'Enter' && !isEnter(e)) return; // a Korean/Japanese IME is finishing a word
    if (e.key === 'Escape') { input.blur(); return; }
    if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); pin(); }
  });
  $('[data-composer]').addEventListener('submit', (e) => { e.preventDefault(); pin(); });

  let pinning = false;
  async function pin() {
    const body = input.value.trim();
    if (!body && r.sketch && !pinning) { toast('Add a few words to go with the sketch.'); return focusInput(); }
    if (!body || pinning) return focusInput();
    if (r.drawing) finishSketch();
    // A sketch belongs to the frame it was drawn on.
    let start = r.sketch && r.mode === 'point' ? r.sketchAt : videoEl.currentTime || 0;
    let end = null;
    if (r.mode === 'range') {
      if (r.rangeStart === null || r.rangeEnd === null) return toast('Mark where the range ends — press ] or tap End.');
      start = r.rangeStart;
      end = r.rangeEnd;
    }
    pinning = true;
    const privateTo = $('[data-visibility]').value || null;
    const fromStarter = schema.noteCategories && r.starter && body.startsWith(r.starter.prefix) ? { category: r.starter.key, category_source: 'starter' } : {};
    const { data: note, error } = await sb.from('notes').insert({ take_id: take.id, t_start: start.toFixed(2), t_end: end === null ? null : end.toFixed(2), body, private_to: privateTo, sketch: r.sketch ? { v: 1, strokes: r.sketch } : null, ...fromStarter }).select('id').single();
    pinning = false;
    if (error) return toast(friendlyError(error), 'error');
    // In a private note only the recipient can be mentioned (they're notified anyway).
    const toEveryone = !privateTo && /(^|[\s(])@everyone\b/.test(body);
    const mentioned = members.filter((m) => m.user_id !== me.id && (toEveryone || body.includes(`@${m.name}`)) && (!privateTo || m.user_id === privateTo));
    if (toEveryone) logEvent('mention_everyone', { where: 'note' });
    if (mentioned.length) await sb.from('note_mentions').insert(mentioned.map((m) => ({ note_id: note.id, user_id: m.user_id })));
    r.starter = null;
    input.value = '';
    try { sessionStorage.removeItem(DRAFT_KEY); } catch {}
    paintFold();
    input.blur();
    // On phones the form folds back into the "Add a note" bar, so the notes and the video are in view again.
    if (composer.contains(document.activeElement)) document.activeElement.blur();
    setComposer(false);
    dropSketch();
    setMode('point');
    paintMentions();
    r.selected = note.id;
    r.justPinned = note.id;
    setTimeout(() => { if (r.justPinned === note.id) r.justPinned = null; }, 1600);
    await loadNotes();
    view.querySelector(`[data-note="${note.id}"]`)?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    if (!seen('first_note')) { markSeen('first_note'); logEvent('first_note', { sample: Boolean(project.is_sample), private: Boolean(privateTo) }); }
    if (project.is_sample) sampleMoment('note');
    const recipient = privateTo ? members.find((m) => m.user_id === privateTo)?.name : null;
    toast(recipient
      ? `Private note pinned. Only ${recipient.split(' ')[0]} can see it.`
      : `Note added at ${end === null ? fmt(start) : `${fmt(start)}–${fmt(end)}`}.${toEveryone ? ' Everyone in the project will see it in their feedback.' : mentioned.length ? ` ${mentioned.map((m) => m.name.split(' ')[0]).join(' and ')} will see it in their feedback.` : ''}`);
  }

  // ---------- Keyboard ----------
  function onKey(e) {
    if (r.drawing && (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); r.drawing.undo(); return; }
    if (e.target.closest('input, textarea, dialog') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (r.drawing && (e.key === 'Escape' || e.key === 'Enter')) { e.preventDefault(); finishSketch(); return; }
    if (e.shiftKey && e.key.toLowerCase() === 'n' && queue?.next) { e.preventDefault(); navigate(queue.next); return; }
    const notes = shownNotes();
    const step = (dir) => {
      const i = notes.findIndex((n) => n.id === r.selected);
      const n = notes[Math.max(0, Math.min(notes.length - 1, i + dir))];
      if (n) { r.selected = n.id; seek(n.t_start); paintNotes(); }
    };
    const actions = {
      ' ': () => play(videoEl.paused), k: () => play(false), j: () => seek(videoEl.currentTime - 5), l: () => seek(videoEl.currentTime + 5),
      arrowleft: () => seek(videoEl.currentTime - 5), arrowright: () => seek(videoEl.currentTime + 5),
      d: () => (r.drawing ? finishSketch() : startSketch()), b: abLoop, t: tap, c: toggleCompare, m: toggleMirror, o: toggleStage, n: () => { setMode('point'); focusInput(); }, '[': () => mark('start'), ']': () => { mark('end'); if (r.rangeEnd !== null) focusInput(); },
      f: toggleFull, w: toggleTheater, escape: () => (playerCol.classList.contains('is-full') && !fsElement() ? toggleFull() : setLoop(null)), arrowup: () => step(-1), arrowdown: () => step(1),
      '<': () => stepSpeed(-1), '>': () => stepSpeed(1), ',': () => e.shiftKey && stepSpeed(-1), '.': () => e.shiftKey && stepSpeed(1)
    };
    const action = actions[e.key.toLowerCase()];
    if (action) { e.preventDefault(); action(); }
  }
  document.addEventListener('keydown', onKey);
  // Theater mode (W): the video takes the full width and the notes move below it. Remembered on this device.
  const THEATER_KEY = 'looproom:theater';
  function setTheater(on) {
    document.body.classList.toggle('theater', on);
    $('[data-theater]')?.setAttribute('aria-pressed', String(on));
    try { localStorage.setItem(THEATER_KEY, on ? '1' : ''); } catch { /* private mode */ }
  }
  function toggleTheater() { setTheater(!document.body.classList.contains('theater')); }
  $('[data-theater]')?.addEventListener('click', toggleTheater);
  try { setTheater(localStorage.getItem(THEATER_KEY) === '1'); } catch { setTheater(false); }
  setSpeed(savedSpeed()); // the last speed used on this device (after the player is fully set up)

  // ---------- Live updates: teammates' notes appear without refreshing ----------
  let reloadTimer;
  const channel = sb.channel(`notes:${videoId}`)
    .on('postgres_changes', { event: '*', schema: 'public', table: 'notes', filter: `video_id=eq.${videoId}` }, () => { clearTimeout(reloadTimer); reloadTimer = setTimeout(loadNotes, 300); })
    // Replies can't be filtered by video, so reload only when one belongs to a note shown here.
    .on('postgres_changes', { event: '*', schema: 'public', table: 'note_replies' }, (payload) => {
      const noteId = payload.new?.note_id || payload.old?.note_id;
      if (!noteId || r.notes.some((n) => n.id === noteId)) { clearTimeout(reloadTimer); reloadTimer = setTimeout(loadNotes, 300); }
    })
    .subscribe();

  wireUpload();
  $('[data-video-more]')?.addEventListener('click', moreActions);
  // Share: a progress card (Take 1 next to the latest), or the read-only guest link. In the sample too, as a preview.
  const openShare = () => shareChoice({ projectId, videoId, videoTitle: video.title, sample: project.is_sample, takes: takes.length, latest: takes[takes.length - 1]?.number, linkShare: () => shareVideo(videoId, video.title, { projectId, isOwner, canManage: canShareLinks(project, isOwner) }) });
  $('[data-share-video]')?.addEventListener('click', openShare);
  $('[data-invite-strip] [data-invite-copy]')?.addEventListener('click', () => copyInvite(projectId, 'review'));
  $('[data-invite-dismiss]')?.addEventListener('click', () => {
    try { localStorage.setItem(`looproom:inviteStrip:${projectId}`, 'hidden'); } catch {}
    $('[data-invite-strip]')?.remove();
  });
  // The first private note: say who will see it.
  $('[data-visibility]').addEventListener('change', async (e) => {
    if (!e.target.value) return;
    const name = members.find((m) => m.user_id === e.target.value)?.name || '';
    if (!(await explainPrivate(name))) e.target.value = '';
  });
  const closeTips = reviewTips({ isOwner: isOwner || project.is_sample });
  setMode('point');
  await loadNotes();
  // A later take that isn't lined up with Take 1 yet: line it up by the music in the background, then re-place notes.
  if (schema.align && take.number > 1 && take.align == null && !project.is_sample) {
    setTimeout(async () => {
      try {
        const urlFirst = await takeUrl(takes[0].storage_path);
        const align = await alignTake({ take, first: takes[0], urlFirst, urlTake: signed.signedUrl });
        if (align !== null && document.contains(videoEl)) { take.align = align; loadNotes(); }
      } catch {}
    }, 2500);
  }
  r.frame = requestAnimationFrame(tick);
  // Opened from Inbox, Feedback, or Home: select that note and go to its moment.
  const wantedNote = new URLSearchParams(location.search).get('note');
  const target = wantedNote && r.notes.find((n) => n.id === wantedNote);
  if (target) {
    r.selected = target.id;
    const jump = () => {
      if (!videoEl.isConnected) return;
      seek(target.t_end === null ? Math.max(0, target.t_start - 1) : target.t_start);
      paintNotes();
      view.querySelector(`[data-note="${target.id}"]`)?.scrollIntoView({ block: 'nearest' });
    };
    if (videoEl.readyState >= 1) jump(); else videoEl.addEventListener('loadedmetadata', jump, { once: true });
  } else {
    // ?t=42 opens at that second (count sheet references, shared moments).
    // &from=<take> means the time was read off that take: move it to the same moment in this one when they're lined up.
    const params = new URLSearchParams(location.search);
    const from = takes.find((t) => t.id === params.get('from'));
    const at = Number(params.get('t')) + ((from && shiftBetween(from, take)) || 0);
    if (at > 0) { const go = () => { if (videoEl.isConnected) seek(at); }; if (videoEl.readyState >= 1) go(); else videoEl.addEventListener('loadedmetadata', go, { once: true }); }
  }

  // Uploaded a new take as its own video by mistake? Move its takes and notes onto the right video.
  // ⋯ on a video: the destructive actions live here, in red, each behind a confirmation that says what goes.
  // Phones keep only Takes and New take on top; Compare and Share move in here.
  async function moreActions(event) {
    const narrow = matchMedia('(max-width: 600px)').matches;
    const choice = await actionSheet({ title: video.title, anchor: event?.currentTarget, actions: [
      ...(narrow ? [{ value: 'compare', label: r.compare.on ? 'Stop comparing' : 'Compare', hint: 'Play another take or video side by side' }] : []),
      ...(narrow ? [{ value: 'share', label: 'Share', hint: 'A progress card for Instagram, or a read-only link' }] : []),
      ...(canManageVideo ? [{ value: 'rename', label: 'Rename video' }] : []),
      ...(canDeleteTake ? [{ value: 'take', label: `Delete Take ${take.number}`, hint: schema.trash ? 'Moves to Trash for 30 days' : 'Just this take and the notes left on it', danger: true }] : []),
      ...(canDeleteVideo ? [{ value: 'video', label: 'Delete video', hint: schema.trash ? `${takes.length > 1 ? `All ${takes.length} takes` : 'The video'} and its notes · Trash keeps it 30 days` : takes.length > 1 ? `All ${takes.length} takes and their notes` : 'The video and its notes', danger: true }] : [])
    ] });
    if (choice === 'compare') return toggleCompare();
    if (choice === 'share') return openShare();
    if (choice === 'rename') {
      const title = await renameVideo(video);
      if (!title) return;
      video.title = title;
      const h = view.querySelector('.review-head h1'); if (h) h.textContent = title;
      setCrumbs([['Projects', '/app/projects'], [project.title, `/app/p/${projectId}`], [title]]);
      return;
    }
    if (choice === 'take') return deleteTake();
    if (choice === 'video') return deleteVideo();
  }
  async function deleteTake() {
    if (schema.trash) {
      const { error } = await sb.rpc('trash_item', { p_kind: 'take', p_id: take.id });
      if (error) return toast(friendlyError(error), 'error');
      logEvent('take_deleted', { trash: true });
      navigate(base, { replace: true });
      toast(`Take ${take.number} moved to Trash.`, 'info', { label: 'Undo', run: () => restoreFromTrash('take', take.id, () => navigate(`${base}?take=${take.number}`, { replace: true })) });
      return;
    }
    const { count } = await sb.from('notes').select('id', { count: 'exact', head: true }).eq('take_id', take.id);
    const sure = await dialog({
      title: `Delete Take ${take.number}?`,
      body: `${count ? `Its ${count} ${count === 1 ? 'note' : 'notes'} will be deleted too. ` : ''}Other takes and their notes stay as they are. This can’t be undone.`,
      confirm: 'Delete take',
      danger: true
    });
    if (!sure) return;
    const { error } = await sb.from('takes').delete().eq('id', take.id);
    if (error) return toast(friendlyError(error), 'error');
    removeTakeFiles([take]);
    logEvent('take_deleted', {});
    toast(`Take ${take.number} deleted.`);
    navigate(base, { replace: true });
  }
  async function deleteVideo() {
    const back = () => navigate(`${base}`, { replace: true });
    if (await confirmDeleteVideo({ projectId, projectTitle: project.title, video, takes, afterUndo: back })) navigate(`/app/p/${projectId}`, { replace: true });
  }



  function wireUpload() {
    const fileInput = $('[data-file]');
    $$('[data-upload]').forEach((b) => b.addEventListener('click', () => fileInput.click()));
    fileInput.addEventListener('change', async () => {
      const file = fileInput.files?.[0];
      fileInput.value = '';
      if (!file) return;
      try {
        const added = await withUploadBar(`${video.title} · new take`, (stage, signal) => uploadTake({ projectId, videoId, file, onStage: stage, signal }));
        toast(`Take ${added.number} is up. Open notes from earlier takes came along.`);
        navigate(`${base}?take=${added.number}`);
      } catch (err) {
        if (wasCanceled(err)) return toast('Upload canceled.');
        toast(friendlyError(err), 'error');
      }
    });
  }

  return () => {
    chrome.stop();
    closeTips();
    cancelAnimationFrame(r.frame);
    document.removeEventListener('keydown', onKey);
    document.removeEventListener('fullscreenchange', onFsChange);
    fullObserver?.disconnect();
    document.removeEventListener('webkitfullscreenchange', onFsChange);
    if (fsElement()) (document.exitFullscreen || document.webkitExitFullscreen).call(document)?.catch?.(() => {});
    document.body.classList.remove('player-full');
    vv?.removeEventListener('resize', onViewport);
    vv?.removeEventListener('scroll', onViewport);
    stickObserver?.disconnect();
    document.removeEventListener('click', outside);
    window.removeEventListener('resize', onResize);
    r.drawing?.stop();
    video2.pause();
    // Stop downloading the take once you've left (phones keep loading a detached video otherwise).
    for (const v of [videoEl, video2]) { v.pause(); v.removeAttribute('src'); v.load(); }
    view.removeEventListener('click', onClick);
    view.removeEventListener('submit', onReply);
    sb.removeChannel(channel);
    videoEl.pause();
  };
}

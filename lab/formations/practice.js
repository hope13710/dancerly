// Practice videos against the plan:
//   #/p/:id/practice            the practice videos of a piece, and adding one
//   #/p/:id/practice/:pid       review: the video, the formation moving with it, notes on a moment or a range,
//                               and "With original": the choreo video (or the formation) stacked above the practice
//   #/p/:id/practice/:pid/line-up   lining the practice up with the piece: by the music, or by hand
// A practice keeps one number, offset: piece time = practice time + offset.
import { positionsAt, sortScenes, countLabel, clock, clockFine, uid, dancerLabel } from './model.js';
import { getPiece, savePiece, putMedia, mediaUrl, mediaDuration, deleteMedia } from './store.js';
import { createStage } from './stage.js';
import { peaksOf } from './timeline.js';
import { offsetByMusic, follow } from '/app/compare.js';
import { $, $$, esc, ic, toast, sheet, menu, pickFile, ago } from './ui.js';

const save = (piece) => savePiece(piece);

// ---------- The list ----------
export function mountPractices(root, id, { go }) {
  const piece = getPiece(id);
  if (!piece) { go('#/'); return () => {}; }
  const list = [...(piece.practices || [])].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  root.innerHTML = `
  <div class="fm-page">
    <header class="fm-top"><a class="fm-icon-btn" href="#/p/${piece.id}" aria-label="Back to the formations">${ic('back')}</a><div class="fm-title"><b>Practice videos</b><span class="fm-status">${esc(piece.title)}</span></div><span></span></header>
    <div class="fm-page-body">
      <button type="button" class="fm-btn primary large" data-add>${ic('upload')}Add a practice video</button>
      <p class="fm-muted">Check the formations against a run-through: the plan moves along with the video, and notes land on the exact moment.</p>
      ${list.length ? `<ul class="fm-list">${list.map((p) => `<li><a href="#/p/${piece.id}/practice/${p.id}">${ic('video')}<span><b>${esc(p.name)}</b><em>${p.duration ? clock(p.duration) : ''}${p.notes?.length ? ` · ${p.notes.length} note${p.notes.length === 1 ? '' : 's'}` : ''} · ${ago(p.createdAt)}${p.offset === null || p.offset === undefined ? ' · not lined up yet' : ''}</em></span>${ic('right')}</a></li>`).join('')}</ul>` : ''}
    </div>
  </div>`;
  $('[data-add]', root).addEventListener('click', async () => {
    const file = await pickFile('video/*');
    if (!file) return;
    const key = `practice:${piece.id}:${uid()}`;
    try { await putMedia(key, file); } catch { toast('Couldn’t keep that video in this browser. Try a shorter one.'); return; }
    const duration = await mediaDuration(await mediaUrl(key), 'video');
    const p = { id: uid(), key, name: file.name.replace(/\.[^.]+$/, '') || 'Practice', duration, offset: null, notes: [], createdAt: new Date().toISOString() };
    const fresh = getPiece(piece.id);
    fresh.practices = [...(fresh.practices || []), p];
    save(fresh);
    go(`#/p/${piece.id}/practice/${p.id}/line-up`);
  });
  return () => {};
}

// ---------- Review ----------
export function mountReview(root, id, pid, { go }) {
  let piece = getPiece(id);
  const practice = piece?.practices?.find((p) => p.id === pid);
  if (!practice) { go(piece ? `#/p/${id}/practice` : '#/'); return () => {}; }
  let sort = 'video';
  let open = true;
  let withOriginal = false;
  let range = null; // { start } while a range note is being marked
  const cleanups = [];
  const names = piece.dancers.filter((d) => d.name?.trim()).map((d) => d.name.trim());

  root.innerHTML = `
  <div class="fm-review">
    <div class="fm-review-media">
      <div class="fm-review-bar">
        <a class="fm-icon-btn on-dark" href="#/p/${piece.id}/practice" aria-label="Back">${ic('down')}</a>
        <b>${esc(practice.name)}</b>
        <button type="button" class="fm-chip on-dark" data-compare aria-pressed="false">${ic('compare')}With original</button>
        <button type="button" class="fm-icon-btn on-dark" data-more aria-label="More">${ic('vmore')}</button>
      </div>
      <div class="fm-original" data-original hidden></div>
      <div class="fm-practice-video"><video data-video playsinline preload="auto"></video><span class="fm-video-time" data-time>00:00 / 00:00</span></div>
      <input type="range" class="fm-scrub" data-scrub min="0" max="1000" value="0" aria-label="Position in the practice video" />
    </div>
    <div class="fm-review-body">
      <section class="fm-formation-card">
        <header><button type="button" data-toggle aria-expanded="true"><b>${esc(piece.title)}</b><span data-form-where></span>${ic('up')}</button></header>
        <div class="fm-formation-mini" data-mini></div>
        <div class="fm-lineup-note" data-lineup hidden><p>Line this video up with the piece to see the formation move with it.</p><a class="fm-btn primary" href="#/p/${piece.id}/practice/${practice.id}/line-up">Line up</a></div>
      </section>
      <div class="fm-feedback-head"><h2>Feedback <span data-count></span></h2>
        <label class="fm-select">${ic('sort')}<select data-sort aria-label="Sort"><option value="video">Video order</option><option value="new">Newest first</option></select></label></div>
      <ul class="fm-notes" data-notes></ul>
    </div>
    <div class="fm-review-actions">
      <button type="button" class="fm-btn large" data-range>${ic('range')}<span>Range note</span></button>
      <button type="button" class="fm-btn primary large" data-point>${ic('clock')}<span>Note at this moment</span></button>
    </div>
  </div>`;
  const rv = $('.fm-review', root);
  const video = $('[data-video]', rv);
  const scrub = $('[data-scrub]', rv);
  let original = null; // video element or a stage
  let bigStage = null;

  mediaUrl(practice.key).then((url) => { if (url) video.src = url; else toast('This video isn’t in this browser anymore.'); });

  const mini = createStage($('[data-mini]', rv), { stage: piece.stage, mini: true });
  mini.build(piece.dancers);
  const pieceTime = () => (practice.offset === null || practice.offset === undefined ? null : video.currentTime + practice.offset);

  function paint() {
    const t = video.currentTime || 0;
    const d = video.duration || practice.duration || 0;
    $('[data-time]', rv).textContent = `${clock(t)} / ${clock(d)}`;
    if (document.activeElement !== scrub) scrub.value = d ? String(Math.round((t / d) * 1000)) : '0';
    const pt = pieceTime();
    $('[data-lineup]', rv).hidden = pt !== null;
    $('[data-mini]', rv).hidden = pt === null || !open;
    if (pt !== null) {
      const pos = positionsAt(piece.scenes, piece.dancers, pt);
      mini.render(pos);
      bigStage?.render(pos);
      const list = sortScenes(piece.scenes);
      let i = list.findIndex((s) => pt < s.at);
      if (i === -1) i = list.length;
      const s = list[Math.max(0, i - 1)];
      const c = countLabel(pt, piece.music);
      $('[data-form-where]', rv).textContent = `Formation ${Math.max(1, i)}${s?.label ? ` · ${s.label}` : ''}${c ? ` · count ${c}` : ''}`;
    } else $('[data-form-where]', rv).textContent = '';
    if (original?.tagName === 'VIDEO') follow(video, original, practice.offset || 0, video.playbackRate);
    $('[data-range]', rv).innerHTML = range ? `${ic('range')}<span>End range at ${clock(t)}</span>` : `${ic('range')}<span>Range note</span>`;
    $('[data-range]', rv).classList.toggle('on', Boolean(range));
  }
  let frame = 0;
  const loop = () => { paint(); frame = requestAnimationFrame(loop); };
  video.addEventListener('play', () => { cancelAnimationFrame(frame); loop(); });
  video.addEventListener('pause', () => { cancelAnimationFrame(frame); paint(); });
  video.addEventListener('seeked', paint);
  video.addEventListener('loadedmetadata', paint);
  video.addEventListener('click', () => (video.paused ? video.play() : video.pause()));
  scrub.addEventListener('input', () => { const d = video.duration || 0; video.currentTime = (Number(scrub.value) / 1000) * d; });
  cleanups.push(() => { cancelAnimationFrame(frame); video.pause(); original?.pause?.(); });

  // ---------- Notes ----------
  const mentionHtml = (text) => {
    let html = esc(text);
    for (const n of names.sort((a, b) => b.length - a.length)) html = html.replace(new RegExp(`@${n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g'), `<b class="fm-mention">@${esc(n)}</b>`);
    return html;
  };
  function paintNotes() {
    const notes = [...(practice.notes || [])].sort(sort === 'video' ? (a, b) => a.t - b.t : (a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
    $('[data-count]', rv).textContent = notes.length || '';
    $('[data-notes]', rv).innerHTML = notes.length ? notes.map((n) => `
      <li class="fm-note" data-note="${n.id}">
        <div class="fm-note-head"><span class="fm-avatar">Y</span><b>You</b>
          <button type="button" class="fm-time-chip" data-seek="${n.t}">${ic(n.end !== null && n.end !== undefined ? 'range' : 'clock')}${clockFine(n.t).slice(0, 5)}${n.end !== null && n.end !== undefined ? `–${clock(n.end)}` : ''}</button>
          <button type="button" class="fm-icon-btn" data-note-more aria-label="More">${ic('more')}</button></div>
        <p>${mentionHtml(n.text)}</p><em>${ago(n.createdAt)}</em>
      </li>`).join('') : '<li class="fm-empty-note">No notes yet. Pause on a moment and add one: @name tells that dancer it’s for them.</li>';
  }
  async function compose({ t, end = null }) {
    video.pause();
    const text = await sheet({
      title: end !== null ? `Note for ${clock(t)}–${clock(end)}` : `Note at ${clockFine(t)}`,
      body: `${names.length ? `<div class="fm-mention-row" aria-label="Mention a dancer">${names.map((n) => `<button type="button" class="fm-chip" data-mention="${esc(n)}">@${esc(n)}</button>`).join('')}</div>` : ''}<label class="fm-field"><span class="sr-only">Note</span><textarea rows="3" maxlength="500" placeholder="What should change here?"></textarea></label>`,
      actions: [{ label: 'Cancel', value: null }, { label: 'Add note', kind: 'primary', read: (n) => n.querySelector('textarea').value.trim() || false }],
      onOpen: (n) => n.addEventListener('click', (ev) => {
        const m = ev.target.closest('[data-mention]');
        if (!m) return;
        const ta = n.querySelector('textarea');
        const at = ta.selectionStart ?? ta.value.length;
        const insert = `${at && !/\s$/.test(ta.value.slice(0, at)) ? ' ' : ''}@${m.dataset.mention} `;
        ta.value = ta.value.slice(0, at) + insert + ta.value.slice(at);
        ta.focus();
        ta.selectionStart = ta.selectionEnd = at + insert.length;
      })
    });
    if (!text) return;
    piece = getPiece(id);
    const p = piece.practices.find((x) => x.id === pid);
    p.notes = [...(p.notes || []), { id: uid(), t: Math.round(t * 100) / 100, end: end === null ? null : Math.round(end * 100) / 100, text, createdAt: new Date().toISOString() }];
    save(piece);
    practice.notes = p.notes;
    paintNotes();
    toast('Note added.');
  }

  rv.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.matches('[data-point]')) compose({ t: video.currentTime });
    else if (b.matches('[data-range]')) {
      if (!range) { range = { start: video.currentTime }; video.play(); toast('Playing. Press “End range” where the part ends.'); paint(); }
      else { const start = range.start, end = Math.max(video.currentTime, start + 0.5); range = null; paint(); compose({ t: start, end }); }
    } else if (b.matches('[data-seek]')) { video.currentTime = Number(b.dataset.seek); }
    else if (b.matches('[data-toggle]')) { open = !open; b.setAttribute('aria-expanded', String(open)); b.querySelector('svg:last-child').outerHTML = ic(open ? 'up' : 'down'); paint(); }
    else if (b.matches('[data-compare]')) toggleOriginal(b);
    else if (b.matches('[data-note-more]')) {
      const nid = b.closest('[data-note]').dataset.note;
      menu(b, [{ label: 'Delete note', danger: true, run: () => { piece = getPiece(id); const p = piece.practices.find((x) => x.id === pid); p.notes = p.notes.filter((n) => n.id !== nid); save(piece); practice.notes = p.notes; paintNotes(); } }]);
    } else if (b.matches('[data-more]')) {
      menu(b, [
        { label: 'Line up again', run: () => go(`#/p/${id}/practice/${pid}/line-up`) },
        { label: 'Save side-by-side video', run: () => exportStacked() },
        { label: 'Remove this video', danger: true, run: async () => { const ok = await sheet({ title: 'Remove this practice video?', body: '<p>The video and its notes are removed from this browser.</p>', actions: [{ label: 'Cancel', value: false }, { label: 'Remove', kind: 'danger', value: true }] }); if (!ok) return; piece = getPiece(id); piece.practices = piece.practices.filter((x) => x.id !== pid); save(piece); deleteMedia(practice.key).catch(() => {}); go(`#/p/${id}/practice`); } }
      ]);
    }
  });
  $('[data-sort]', rv).addEventListener('change', (ev) => { sort = ev.target.value; paintNotes(); });

  // ---------- With original ----------
  async function toggleOriginal(b) {
    if (practice.offset === null || practice.offset === undefined) { go(`#/p/${id}/practice/${pid}/line-up`); return; }
    withOriginal = !withOriginal;
    b.setAttribute('aria-pressed', String(withOriginal));
    const box = $('[data-original]', rv);
    box.hidden = !withOriginal;
    rv.classList.toggle('stacked', withOriginal);
    if (!withOriginal) { original?.pause?.(); return; }
    if (original || bigStage) return;
    const m = piece.music;
    if (m?.kind === 'video' && m.key) {
      const url = await mediaUrl(m.key);
      original = document.createElement('video');
      original.muted = true;
      original.playsInline = true;
      original.setAttribute('playsinline', '');
      original.src = url;
      box.innerHTML = '<span class="fm-badge">Original</span>';
      box.prepend(original);
    } else {
      // No choreo video: the plan itself is the original.
      box.innerHTML = '<span class="fm-badge">Plan</span><div class="fm-original-stage"></div>';
      bigStage = createStage($('.fm-original-stage', box), { stage: piece.stage, mini: true });
      bigStage.build(piece.dancers);
    }
    paint();
  }

  // ---------- Export: the original and the practice stacked, as one video ----------
  async function exportStacked() {
    if (practice.offset === null || practice.offset === undefined) { toast('Line the video up first.'); return; }
    if (!window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) { toast('This browser can’t record video. Try Chrome or Safari on a computer.'); return; }
    const m = piece.music;
    const topUrl = m?.kind === 'video' && m.key ? await mediaUrl(m.key) : null;
    const W = 720, H = 1280;
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const g = canvas.getContext('2d');
    const bottom = document.createElement('video');
    bottom.src = await mediaUrl(practice.key); bottom.playsInline = true; bottom.crossOrigin = 'anonymous';
    const top = topUrl ? Object.assign(document.createElement('video'), { src: topUrl, muted: true, playsInline: true }) : null;
    const offStage = document.createElement('div');
    offStage.style.cssText = 'position:fixed;left:-9999px;width:720px;height:560px';
    document.body.appendChild(offStage);
    const planStage = top ? null : createStage(offStage, { stage: piece.stage, mini: true });
    planStage?.build(piece.dancers);
    await Promise.all([bottom, top].filter(Boolean).map((v) => new Promise((r) => { if (v.readyState >= 1) r(); else v.addEventListener('loadedmetadata', r, { once: true }); })));
    // The part both videos cover.
    const off = practice.offset;
    const start = Math.max(0, -off);
    const end = top ? Math.min(bottom.duration, top.duration - off) : bottom.duration;
    if (!(end - start > 1)) { offStage.remove(); toast('The two videos barely overlap. Check the line-up.'); return; }
    const progress = sheet({ title: 'Saving the video…', body: '<p class="fm-muted">It plays through once while it records. Keep this tab open.</p><progress data-export max="1" value="0"></progress>', actions: [{ label: 'Stop', value: 'stop' }] });
    let stopped = false;
    progress.then((v) => { if (v === 'stop' || v === null) stopped = true; });
    const ac = new (window.AudioContext || window.webkitAudioContext)();
    const dest = ac.createMediaStreamDestination();
    ac.createMediaElementSource(bottom).connect(dest);
    const stream = new MediaStream([...canvas.captureStream(30).getVideoTracks(), ...dest.stream.getAudioTracks()]);
    const type = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
    const rec = new MediaRecorder(stream, type ? { mimeType: type, videoBitsPerSecond: 4_000_000 } : undefined);
    const chunks = [];
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    const done = new Promise((r) => { rec.onstop = r; });
    bottom.currentTime = start;
    if (top) top.currentTime = start + off;
    await new Promise((r) => bottom.addEventListener('seeked', r, { once: true }));
    rec.start(500);
    await bottom.play();
    if (top) top.play().catch(() => {});
    const svgImg = new Image();
    const drawFit = (src, sw, sh, y, h) => { const k = Math.max(W / sw, h / sh); const dw = sw * k, dh = sh * k; g.save(); g.beginPath(); g.rect(0, y, W, h); g.clip(); g.drawImage(src, (W - dw) / 2, y + (h - dh) / 2, dw, dh); g.restore(); };
    await new Promise((resolve) => {
      const tick = () => {
        if (stopped || bottom.ended || bottom.currentTime >= end) { resolve(); return; }
        g.fillStyle = '#14171d'; g.fillRect(0, 0, W, H);
        if (top) { follow(bottom, top, off, 1); if (top.readyState >= 2) drawFit(top, top.videoWidth, top.videoHeight, 0, H / 2); }
        else if (planStage) {
          planStage.render(positionsAt(piece.scenes, piece.dancers, bottom.currentTime + off));
          const xml = new XMLSerializer().serializeToString(planStage.svg);
          svgImg.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(xml.replace('<svg', '<svg style="background:#1d222a"'))}`;
          if (svgImg.complete) drawFit(svgImg, 720, 560, 0, H / 2);
        }
        if (bottom.readyState >= 2) drawFit(bottom, bottom.videoWidth, bottom.videoHeight, H / 2, H / 2);
        g.fillStyle = 'rgba(0,0,0,0.55)'; g.fillRect(16, 16, 112, 36); g.fillRect(16, H / 2 + 16, 112, 36);
        g.fillStyle = '#fff'; g.font = '600 20px Inter, system-ui, sans-serif';
        g.fillText(top ? 'Original' : 'Plan', 28, 41); g.fillText('Practice', 28, H / 2 + 41);
        const bar = $('[data-export]');
        if (bar) bar.value = (bottom.currentTime - start) / (end - start);
        requestAnimationFrame(tick);
      };
      tick();
    });
    bottom.pause(); top?.pause();
    rec.stop();
    await done;
    ac.close();
    offStage.remove();
    $('.fm-sheet-back')?.remove();
    if (stopped && !chunks.length) return;
    const blob = new Blob(chunks, { type: rec.mimeType || 'video/webm' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `${practice.name} vs ${top ? 'original' : 'plan'}.${(rec.mimeType || '').includes('mp4') ? 'mp4' : 'webm'}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    toast('Saved to your downloads.');
  }

  paintNotes();
  paint();
  return () => cleanups.forEach((fn) => fn());
}

// ---------- Line-up ----------
export function mountLineUp(root, id, pid, { go }) {
  const piece = getPiece(id);
  const practice = piece?.practices?.find((p) => p.id === pid);
  if (!practice) { go('#/'); return () => {}; }
  const m = piece.music;
  const hasOriginal = Boolean(m?.key);
  let offset = practice.offset ?? 0;
  const cleanups = [];
  const first = sortScenes(piece.scenes)[0];

  root.innerHTML = `
  <div class="fm-page fm-lineup">
    <header class="fm-top"><a class="fm-icon-btn" href="#/p/${piece.id}/practice/${practice.id}" aria-label="Back">${ic('back')}</a><div class="fm-title"><b>Line up</b><span class="fm-status">${esc(practice.name)}</span></div><span></span></header>
    <div class="fm-page-body">
      <div class="fm-pair">
        <figure><span class="fm-badge">${hasOriginal ? (m.kind === 'video' ? 'Original' : 'Song') : 'Plan'}</span><div data-orig-box></div><figcaption data-orig-time>00:00.0</figcaption></figure>
        <figure class="on"><span class="fm-badge">Practice</span><video data-practice playsinline preload="auto"></video><figcaption data-prac-time>00:00.0</figcaption></figure>
      </div>
      <div class="fm-row fm-transport">
        <button type="button" class="fm-play" data-play aria-label="Play both">${ic('play', 'solo')}</button>
        <div><b>${hasOriginal ? 'Play both sounds' : 'Play the practice'}</b><span class="fm-muted" data-offset-text></span></div>
      </div>
      <input type="range" class="fm-scrub" data-scrub min="0" max="1000" value="0" aria-label="Position in the practice video" />
      ${hasOriginal ? `
      <div class="fm-waves" data-waves>
        <div class="fm-wave-lane"><span>${m.kind === 'video' ? 'Original' : 'Song'}</span><canvas data-wave-a></canvas></div>
        <div class="fm-wave-lane on"><span>Practice</span><canvas data-wave-b aria-label="Practice sound. Drag sideways to shift it."></canvas></div>
        <i class="fm-wave-head" aria-hidden="true"></i>
      </div>
      <button type="button" class="fm-btn glow large" data-auto>${ic('sample')}Match by the music</button>
      <p class="fm-muted center" data-auto-text>Play them together: when the two sounds become one, they’re lined up.</p>`
      : `<div class="fm-drop"><p><b>This piece has no music yet,</b> so line the video up by hand: play to where formation 1${first?.label ? ` (${esc(first.label)})` : ''} is reached, then press the button.</p><button type="button" class="fm-btn primary" data-here>Formation 1 is here</button></div>`}
      <div class="fm-nudges" role="group" aria-label="Shift the practice">
        <button type="button" class="fm-btn" data-nudge="-1">−1 s</button><button type="button" class="fm-btn" data-nudge="-0.1">−0.1 s</button>
        <button type="button" class="fm-btn" data-nudge="0.1">+0.1 s</button><button type="button" class="fm-btn" data-nudge="1">+1 s</button>
      </div>
      <button type="button" class="fm-btn primary large" data-done>Done</button>
    </div>
  </div>`;
  const page = $('.fm-lineup', root);
  const prac = $('[data-practice]', page);
  let orig = null, origStage = null, peaksA = null, peaksB = null;
  mediaUrl(practice.key).then((url) => { prac.src = url; if (hasOriginal) peaksOf(url, { rate: 40, seconds: 240 }).then((p) => { peaksB = p; drawWaves(); }).catch(() => {}); });
  if (hasOriginal) {
    mediaUrl(m.key).then((url) => {
      orig = document.createElement(m.kind === 'video' ? 'video' : 'audio');
      orig.src = url; orig.preload = 'auto'; orig.playsInline = true; orig.setAttribute('playsinline', '');
      const box = $('[data-orig-box]', page);
      if (m.kind === 'video') box.appendChild(orig); else { box.innerHTML = `<div class="fm-song">${ic('music')}<span>${esc(m.name || 'Song')}</span></div>`; box.appendChild(orig); orig.hidden = true; }
      peaksOf(url, { rate: 40, seconds: 600 }).then((p) => { peaksA = p; drawWaves(); }).catch(() => {});
    });
  } else {
    const box = $('[data-orig-box]', page);
    box.classList.add('fm-plan-box');
    origStage = createStage(box, { stage: piece.stage, mini: true });
    origStage.build(piece.dancers);
  }

  function paint() {
    const t = prac.currentTime || 0;
    $('[data-prac-time]', page).textContent = clockFine(t);
    $('[data-orig-time]', page).textContent = clockFine(t + offset);
    const d = prac.duration || 0;
    const sc = $('[data-scrub]', page);
    if (document.activeElement !== sc) sc.value = d ? String(Math.round((t / d) * 1000)) : '0';
    $('[data-offset-text]', page).textContent = practice.offset === null && offset === 0 ? 'Not lined up yet' : `Practice ${clockFine(0)} = ${hasOriginal ? 'original' : 'piece'} ${offset < 0 ? '−' : ''}${clockFine(Math.abs(offset))}`;
    $('[data-play]', page).innerHTML = ic(prac.paused ? 'play' : 'pause', 'solo');
    if (orig) follow(prac, orig, offset, 1);
    origStage?.render(positionsAt(piece.scenes, piece.dancers, t + offset));
    drawWaves();
  }
  let frame = 0;
  const loop = () => { paint(); frame = requestAnimationFrame(loop); };
  prac.addEventListener('play', () => { cancelAnimationFrame(frame); loop(); });
  prac.addEventListener('pause', () => { cancelAnimationFrame(frame); orig?.pause(); paint(); });
  prac.addEventListener('seeked', paint);
  prac.addEventListener('loadedmetadata', paint);
  $('[data-scrub]', page).addEventListener('input', (ev) => { prac.currentTime = (Number(ev.target.value) / 1000) * (prac.duration || 0); });
  cleanups.push(() => { cancelAnimationFrame(frame); prac.pause(); orig?.pause(); });

  // Both sounds around the playhead, the practice shifted by the offset: they line up when the peaks do.
  const SPAN = 8; // seconds shown
  function drawWaves() {
    if (!hasOriginal) return;
    const t = prac.currentTime || 0;
    const lanes = [[$('[data-wave-a]', page), peaksA, t + offset, '#a5a6ff'], [$('[data-wave-b]', page), peaksB, t, '#4fd59c']];
    for (const [c, p, at, color] of lanes) {
      if (!c) continue;
      const dpr = window.devicePixelRatio || 1;
      const w = c.clientWidth, h = c.clientHeight;
      if (c.width !== Math.round(w * dpr)) { c.width = Math.round(w * dpr); c.height = Math.round(h * dpr); }
      const g = c.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, h);
      if (!p) continue;
      g.fillStyle = color;
      const from = at - SPAN / 2;
      const bw = w / (SPAN * p.rate);
      for (let i = 0; i < SPAN * p.rate; i += 1) {
        const k = Math.floor((from + i / p.rate) * p.rate);
        if (k < 0 || k >= p.data.length) continue;
        const v = p.data[k] * h * 0.46;
        g.fillRect(i * bw, h / 2 - v, Math.max(1, bw - 0.5), v * 2);
      }
    }
  }
  // Dragging the practice sound sideways shifts it.
  const laneB = $('[data-wave-b]', page);
  if (laneB) {
    let drag = null;
    laneB.addEventListener('pointerdown', (ev) => { drag = { x: ev.clientX, offset }; laneB.setPointerCapture(ev.pointerId); });
    laneB.addEventListener('pointermove', (ev) => { if (!drag) return; offset = Math.round((drag.offset - ((ev.clientX - drag.x) / laneB.clientWidth) * SPAN) * 100) / 100; paint(); });
    laneB.addEventListener('pointerup', () => { drag = null; });
  }

  page.addEventListener('click', async (ev) => {
    const b = ev.target.closest('button');
    if (!b) return;
    if (b.matches('[data-play]')) {
      if (prac.paused) { if (orig && !orig.hidden) orig.muted = false; if (orig) orig.muted = false; prac.play(); } else prac.pause();
    } else if (b.matches('[data-nudge]')) { offset = Math.round((offset - Number(b.dataset.nudge)) * 100) / 100; paint(); }
    else if (b.matches('[data-here]')) { offset = Math.round(((first?.at || 0) - prac.currentTime) * 100) / 100; paint(); toast('Lined up. Play to check, then press Done.'); }
    else if (b.matches('[data-auto]')) {
      const text = $('[data-auto-text]', page);
      b.disabled = true;
      try {
        const lagTo = Math.max(30, (m.duration || 180) + 5);
        const found = await offsetByMusic(await mediaUrl(practice.key), await mediaUrl(m.key), (s) => { text.textContent = s.replace('this take', 'the practice').replace('the other video', 'the original'); }, { lagFrom: -30, lagTo, seconds: 180 });
        if (found === null) text.textContent = 'Couldn’t hear a clear match. Shift it by hand with the buttons below, or drag the practice sound.';
        else { offset = Math.round(found * 100) / 100; text.textContent = 'Matched. Play both: it should sound like one track.'; paint(); }
      } catch { text.textContent = 'Couldn’t read the sound of one of the files. Shift it by hand instead.'; }
      b.disabled = false;
    } else if (b.matches('[data-done]')) {
      const fresh = getPiece(id);
      const p = fresh.practices.find((x) => x.id === pid);
      p.offset = offset;
      savePiece(fresh);
      go(`#/p/${id}/practice/${pid}`);
    }
  });
  paint();
  return () => cleanups.forEach((fn) => fn());
}


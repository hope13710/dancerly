// Formations as a video: the stage moving in time, with the video beside it and the sound, as an MP4 made on this
// device (WebCodecs through Mediabunny); nothing is uploaded. A YouTube video can't be drawn into it, so with one
// beside the stage the export is the stage and the music (or the stage alone).
import { positionsAt, sceneAt, sortScenes, countLabel, spotLabel, clock } from './formation-model.js';
import { loadAssets } from './card-video.js';

export const W = 1920, H = 1080, FPS = 30;
const FONT = 'CardInter, Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif';
const INK = '#0b0c10', FLOOR = '#1b1f27', GRID = 'rgba(255,255,255,0.07)', GRID_MAJOR = 'rgba(255,255,255,0.13)', TEXT = '#e7e9ee', MUTED = '#8e96a3', VIOLET = '#a5a6f6';

let mbx = null;
const lib = () => (mbx ||= import('./vendor/mediabunny-media-1.61.3.js'));

// What this device can make: the first video codec it can encode (H.264 plays everywhere), and the audio one.
export async function exportSupport() {
  if (typeof window.VideoEncoder !== 'function' || typeof window.VideoDecoder !== 'function') return null;
  try {
    const mb = await lib();
    let video = null;
    for (const codec of ['avc', 'vp9', 'av1']) if (await mb.canEncodeVideo(codec, { width: W, height: H, bitrate: 8e6 })) { video = codec; break; }
    if (!video) return null;
    let audio = null;
    if (typeof window.AudioEncoder === 'function') for (const codec of ['aac', 'opus']) if (await mb.canEncodeAudio(codec, { numberOfChannels: 2, sampleRate: 48000, bitrate: 128e3 })) { audio = codec; break; }
    return { video, audio };
  } catch { return null; }
}

// ---------- Drawing one frame ----------
function drawStage(g, box, { plan, names, view, pos, me }) {
  const { half, depth } = plan.stage;
  const pad = 0.6, top = view === 'dancer' ? 1.0 : 0.35, bottom = view === 'dancer' ? 0.35 : 1.0;
  const u = Math.min(box.w / ((half + pad) * 2), box.h / (depth + top + bottom));
  const ox = box.x + box.w / 2, oy = box.y + (box.h - (depth + top + bottom) * u) / 2 + top * u;
  const flip = view === 'dancer', flipX = view !== 'audience';
  const X = (x) => ox + (flipX ? -x : x) * u;
  const Y = (y) => oy + (flip ? y : depth - y) * u;
  g.fillStyle = FLOOR;
  g.beginPath(); g.roundRect(ox - half * u, oy, half * 2 * u, depth * u, 0.25 * u); g.fill();
  g.lineWidth = Math.max(1, u * 0.015);
  for (let x = -half + 0.5; x < half; x += 0.5) { g.strokeStyle = Number.isInteger(x) ? GRID_MAJOR : GRID; g.beginPath(); g.moveTo(ox + x * u, oy); g.lineTo(ox + x * u, oy + depth * u); g.stroke(); }
  for (let y = 0.5; y < depth; y += 0.5) { g.strokeStyle = Number.isInteger(y) ? GRID_MAJOR : GRID; g.beginPath(); g.moveTo(ox - half * u, oy + y * u); g.lineTo(ox + half * u, oy + y * u); g.stroke(); }
  g.fillStyle = MUTED; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.font = `700 ${Math.round(u * 0.22)}px ${FONT}`;
  if ('letterSpacing' in g) g.letterSpacing = `${Math.round(u * 0.04)}px`;
  g.fillText(view === 'mirror' ? 'MIRROR' : 'AUDIENCE', ox, flip ? oy - 0.5 * u : oy + depth * u + 0.5 * u);
  if ('letterSpacing' in g) g.letterSpacing = '0px';
  for (const s of plan.spots) {
    const p = pos[s.id];
    if (!p) continue;
    const x = X(p.x), y = Y(p.y);
    const open = !s.member_id && !(s.name && s.name.trim());
    g.beginPath(); g.arc(x, y, 0.29 * u, 0, Math.PI * 2);
    if (open) { g.setLineDash([u * 0.07, u * 0.06]); g.strokeStyle = s.color; g.lineWidth = u * 0.045; g.stroke(); g.setLineDash([]); }
    else { g.fillStyle = s.color; g.fill(); }
    if (me && s.member_id === me) { g.beginPath(); g.arc(x, y, 0.38 * u, 0, Math.PI * 2); g.strokeStyle = '#fff'; g.lineWidth = u * 0.04; g.stroke(); }
    g.fillStyle = open ? s.color : '#fff';
    g.font = `800 ${Math.round(u * 0.27)}px ${FONT}`;
    g.fillText(String(s.number), x, y + u * 0.01);
    // First names only, to fit under the dot; an unnamed spot keeps its number ("Spot 2", not "Spot").
    const full = spotLabel(s, names);
    const label = full === `Spot ${s.number}` ? full : full.split(' ')[0];
    g.font = `600 ${Math.round(u * 0.2)}px ${FONT}`;
    g.fillStyle = TEXT;
    g.fillText(label, x, y + 0.5 * u);
  }
}

function contain(g, img, x, y, w, h, mirror) {
  const iw = img.videoWidth || img.width, ih = img.videoHeight || img.height;
  if (!iw || !ih) return;
  const k = Math.min(w / iw, h / ih), dw = iw * k, dh = ih * k;
  g.save();
  if (mirror) { g.translate(x + w, 0); g.scale(-1, 1); g.drawImage(img, w - (w - dw) / 2 - dw, y + (h - dh) / 2, dw, dh); }
  else g.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  g.restore();
}

export function drawFrame(canvas, { plan, names, view, counts, title, me = null, frame = null, withVideo = false, mirrorVideo = false, t, logo = null }) {
  const g = canvas.getContext('2d');
  g.fillStyle = INK; g.fillRect(0, 0, W, H);
  const list = sortScenes(plan.scenes);
  const s = sceneAt(plan.scenes, t);
  const n = s ? list.findIndex((x) => x.id === s.id) + 1 : 0;
  // The top line: the piece, then which formation and the count.
  g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.fillStyle = TEXT; g.font = `800 40px ${FONT}`;
  g.fillText(title, 64, 96, 1100);
  g.textAlign = 'right';
  const c = countLabel(t, counts);
  g.fillStyle = VIOLET; g.font = `800 40px ${FONT}`;
  g.fillText(c ? `Count ${c}` : clock(t), W - 64, 96);
  g.fillStyle = MUTED; g.font = `600 30px ${FONT}`;
  g.fillText(n ? `Formation ${n} of ${list.length}${s.label ? ` · ${s.label}` : ''}` : '', W - 64, 140, 900);
  const area = { x: 64, y: 170, w: W - 128, h: H - 170 - 80 };
  if (withVideo) {
    const vw = Math.round(area.w * 0.5) - 16;
    g.fillStyle = '#000';
    g.beginPath(); g.roundRect(area.x, area.y, vw, area.h, 18); g.fill();
    if (frame) { g.save(); g.beginPath(); g.roundRect(area.x, area.y, vw, area.h, 18); g.clip(); contain(g, frame, area.x, area.y, vw, area.h, mirrorVideo); g.restore(); }
    drawStage(g, { x: area.x + vw + 32, y: area.y, w: area.w - vw - 32, h: area.h }, { plan, names, view, pos: positionsAt(plan.scenes, plan.spots, t), me });
  } else {
    drawStage(g, area, { plan, names, view, pos: positionsAt(plan.scenes, plan.spots, t), me });
  }
  // A note under the stage, when this formation has one.
  const note = (s?.note || '').trim();
  g.textAlign = 'left'; g.fillStyle = TEXT; g.font = `500 28px ${FONT}`;
  if (note) g.fillText(note, withVideo ? area.x + Math.round(area.w * 0.5) + 16 : area.x, H - 40, withVideo ? area.w * 0.5 - 16 : area.w - 260);
  if (logo) { const lh = 34, lw = (logo.width / logo.height) * lh; g.globalAlpha = 0.7; g.drawImage(logo, W - 64 - lw, H - 40 - lh + 6, lw, lh); g.globalAlpha = 1; }
}

// ---------- The sound ----------
async function loadSound(url, length) {
  const buf = await (await fetch(url)).arrayBuffer();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  let audio;
  try { audio = await ctx.decodeAudioData(buf); } finally { ctx.close?.(); }
  const rate = audio.sampleRate, frames = Math.max(1, Math.round(length * rate));
  const out = new AudioBuffer({ numberOfChannels: Math.min(2, audio.numberOfChannels), length: frames, sampleRate: rate });
  for (let ch = 0; ch < out.numberOfChannels; ch += 1) out.copyToChannel(audio.getChannelData(ch).subarray(0, frames), ch);
  // A short fade at the end, so it doesn't click off.
  const fade = Math.min(frames, Math.round(rate * 0.3));
  for (let ch = 0; ch < out.numberOfChannels; ch += 1) { const d = out.getChannelData(ch); for (let i = 0; i < fade; i += 1) d[frames - 1 - i] *= i / fade; }
  return out;
}

// Renders the MP4. video: { url, offset, mirror } or null; sound: { url } or null (the clock's file). onProgress(0..1).
// Returns { blob, withSound }. Throws AbortError when signal aborts.
export async function exportFormations({ plan, names, view, counts, title, me, length, video = null, sound = null, onProgress = () => {}, signal }) {
  const support = await exportSupport();
  if (!support) throw new Error('This browser can’t make videos. Try Chrome or Edge on a computer.');
  const mb = await lib();
  const { logo } = await loadAssets();
  const n = Math.max(1, Math.ceil(length * FPS));
  let source = null;
  if (video?.url) {
    try {
      const input = new mb.Input({ source: new mb.UrlSource(video.url), formats: mb.ALL_FORMATS });
      const track = await input.getPrimaryVideoTrack();
      if (track) {
        const dur = await input.computeDuration();
        const k = Math.min(1, 1100 / Math.max(track.displayWidth, track.displayHeight));
        const sink = new mb.CanvasSink(track, { width: Math.round(track.displayWidth * k), height: Math.round(track.displayHeight * k), fit: 'fill', poolSize: 2 });
        source = { input, sink, dur };
      } else input.dispose?.();
    } catch { source = null; }
  }
  let audio = null;
  if (sound?.url && support.audio) { try { audio = await loadSound(sound.url, length); } catch { audio = null; } }
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const output = new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: 'in-memory' }), target: new mb.BufferTarget() });
  const vs = new mb.CanvasSource(canvas, { codec: support.video, bitrate: 6e6, keyFrameInterval: 2 });
  output.addVideoTrack(vs, { frameRate: FPS });
  const as = audio ? new mb.AudioBufferSource({ codec: support.audio, bitrate: 160e3 }) : null;
  if (as) output.addAudioTrack(as);
  await output.start();
  // Frames of the video beside the stage, in order. Before it starts nothing is shown there; once it has ended, its
  // last frame stays (a shorter video doesn't leave a black panel for the rest of the formations).
  const at = (i) => i / FPS + (video?.offset || 0);
  const inVideo = (i) => source && at(i) >= 0 && at(i) <= source.dur - 0.04;
  const wanted = [];
  for (let i = 0; i < n; i += 1) if (inVideo(i)) wanted.push(at(i));
  const frames = source && wanted.length ? source.sink.canvasesAtTimestamps(wanted)[Symbol.asyncIterator]() : null;
  let frame = null;
  try {
    if (as) await as.add(audio);
    for (let i = 0; i < n; i += 1) {
      if (signal?.aborted) throw new DOMException('Stopped', 'AbortError');
      frame = inVideo(i) && frames ? (await frames.next()).value?.canvas || frame : source && at(i) > 0 ? frame : null;
      drawFrame(canvas, { plan, names, view, counts, title, me, frame, withVideo: Boolean(source), mirrorVideo: Boolean(video?.mirror), t: i / FPS, logo });
      await vs.add(i / FPS, 1 / FPS);
      if (i % 10 === 0) onProgress(i / n);
    }
    vs.close();
    as?.close();
    await output.finalize();
  } catch (e) {
    await output.cancel().catch(() => {});
    throw e;
  } finally {
    source?.input?.dispose?.();
  }
  onProgress(1);
  return { blob: new Blob([output.target.buffer], { type: 'video/mp4' }), withSound: Boolean(audio), withVideo: Boolean(source) };
}

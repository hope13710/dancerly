// Music and a video beside the stage, for Formations (migration 087). formation_plans.media:
//   clock: what the formations play to: 'choreo' (the project's choreo video), 'music' (a file), or 'none' (a timer);
//   music: { path, name, duration, bpm, start }  the file is in storage at <project>/formations/…;
//   tempo: { bpm, start }  counts for the timer, when there's no music;
//   ref:   { kind: 'choreo' | 'video' | 'youtube' | 'none', video_id, youtube, title, offset }  the video beside the
//          stage; offset: seconds to add to the formations' time to get the video's.
import { sb } from './client.js';

export const MUSIC_TYPES = 'audio/mpeg,audio/mp4,audio/x-m4a,audio/aac,audio/wav,audio/x-wav,audio/webm,audio/ogg,.mp3,.m4a,.aac,.wav,.ogg';
export const MUSIC_MAX = 50 * 1024 * 1024; // the storage bucket's limit per file

// What the plan plays to and what's beside it, with the defaults filled in.
export function mediaOf(raw, hasChoreo) {
  const m = raw && typeof raw === 'object' ? raw : {};
  // A guest's copy (from a Formations link) has the music's signed url instead of its path.
  const hasMusic = Boolean(m.music?.path || m.music?.url);
  const clock = m.clock === 'music' && hasMusic ? 'music' : m.clock === 'none' ? 'none' : hasChoreo ? 'choreo' : hasMusic ? 'music' : 'none';
  const kinds = ['choreo', 'video', 'youtube', 'none'];
  let ref = m.ref && kinds.includes(m.ref.kind) ? { ...m.ref, offset: Number(m.ref.offset) || 0 } : { kind: hasChoreo ? 'choreo' : 'none', offset: 0 };
  if (ref.kind === 'choreo' && !hasChoreo) ref = { kind: 'none', offset: 0 };
  return { clock, music: hasMusic ? { ...m.music } : null, tempo: m.tempo?.bpm ? { ...m.tempo } : null, ref };
}

// Counts for the formations: the choreo video's (as set in Practice), the music's, or the timer's.
export function countsFor(media, choreoCounts) {
  const c = media.clock === 'choreo' ? choreoCounts : media.clock === 'music' ? media.music : media.tempo;
  return c?.bpm ? { bpm: Number(c.bpm), start: Number(c.start) || 0 } : null;
}

// A file's length in seconds, read by the browser.
export function audioLength(url) {
  return new Promise((resolve) => {
    const a = document.createElement('audio');
    a.preload = 'metadata';
    a.onloadedmetadata = () => resolve(Number.isFinite(a.duration) ? a.duration : null);
    a.onerror = () => resolve(null);
    a.src = url;
  });
}

// Upload a music file next to the project's videos. Returns { path, name, duration }.
export async function uploadMusic(projectId, file) {
  if (file.size > MUSIC_MAX) throw new Error('That file is over 50 MB. Try an MP3 or M4A of the song.');
  const ext = (file.name.split('.').pop() || 'mp3').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'mp3';
  const types = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', webm: 'audio/webm' };
  const type = file.type && file.type.startsWith('audio/') ? file.type : types[ext] || 'audio/mpeg';
  const path = `${projectId}/formations/${crypto.randomUUID()}.${ext}`;
  const local = URL.createObjectURL(file);
  try {
    const duration = await audioLength(local);
    if (duration === null) throw new Error('This file can’t be played here. Try an MP3 or M4A.');
    const { error } = await sb.storage.from('takes').upload(path, file, { contentType: type, upsert: false, cacheControl: '31536000' });
    if (error) throw error;
    return { path, name: file.name.replace(/\.[^.]+$/, '').slice(0, 80), duration: Math.round(duration * 100) / 100, local };
  } catch (e) { URL.revokeObjectURL(local); throw e; }
}

// ---------- The tempo, heard from the music ----------
// Onsets (where the sound gets louder), then the beat length that lines them up best, leaning toward dance tempos
// (90–130 BPM), then where the beats fall. A good first guess: tapping along or typing it in still wins.
export async function detectTempo(source) {
  const buf = source instanceof ArrayBuffer ? source : await (await fetch(source)).arrayBuffer();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  let audio;
  try { audio = await ctx.decodeAudioData(buf); } finally { ctx.close?.(); }
  const RATE = 100; // envelope frames per second
  const data = audio.getChannelData(0);
  const hop = Math.floor(audio.sampleRate / RATE);
  const frames = Math.min(Math.floor(data.length / hop), 120 * RATE);
  if (frames < RATE * 6) return null;
  const energy = new Float32Array(frames);
  for (let f = 0; f < frames; f += 1) {
    let sum = 0;
    for (let i = f * hop, end = i + hop; i < end; i += 2) sum += data[i] * data[i];
    energy[f] = Math.log1p(Math.sqrt(sum / (hop / 2)) * 100);
  }
  const onset = new Float32Array(frames);
  for (let f = 1; f < frames; f += 1) onset[f] = Math.max(0, energy[f] - energy[f - 1]);
  let mean = 0;
  for (const v of onset) mean += v;
  mean /= frames;
  for (let f = 0; f < frames; f += 1) onset[f] = Math.max(0, onset[f] - mean);
  // Autocorrelation over 60–200 BPM, weighted toward ~115.
  const lo = Math.floor((60 / 200) * RATE), hi = Math.ceil((60 / 60) * RATE);
  const score = new Float32Array(hi + 2);
  for (let lag = lo; lag <= hi + 1; lag += 1) {
    let s = 0;
    for (let i = 0; i + lag < frames; i += 1) s += onset[i] * onset[i + lag];
    score[lag] = s / (frames - lag);
  }
  let best = lo, bestW = -1;
  for (let lag = lo; lag <= hi; lag += 1) {
    const bpm = (60 * RATE) / lag;
    const w = score[lag] * Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.6) ** 2);
    if (w > bestW) { bestW = w; best = lag; }
  }
  if (bestW <= 0) return null;
  // Between frames: the peak of a parabola through the three scores around it.
  const a = score[best - 1] || 0, b = score[best], c = score[best + 1] || 0;
  const shift = a - 2 * b + c ? (0.5 * (a - c)) / (a - 2 * b + c) : 0;
  const period = best + Math.max(-0.5, Math.min(0.5, shift));
  const bpm = Math.round(((60 * RATE) / period) * 10) / 10;
  // Where the beats fall: the offset (within one beat) whose beats land on the most sound.
  let phase = 0, phaseScore = -1;
  for (let p = 0; p < period; p += 1) {
    let s = 0;
    for (let t = p; t < frames; t += period) s += onset[Math.round(t)] || 0;
    if (s > phaseScore) { phaseScore = s; phase = p; }
  }
  return { bpm, start: Math.round((phase / RATE) * 100) / 100 };
}

// ---------- A video that follows the formations' clock ----------
// kind 'video': a file (url), muted, nudged to stay in step; kind 'youtube': an embed, muted, moved when it drifts.
export function createFollower(host, { kind, url = null, id = null, youtubePlayer = null, onError = null, poster = null }) {
  if (kind === 'video') {
    host.innerHTML = `<video class="practice-video" playsinline muted preload="auto" crossorigin="anonymous" ${poster ? `poster="${poster}"` : ''} src="${poster ? url : `${url}#t=0.001`}"></video>`;
    const v = host.querySelector('video');
    v.addEventListener('error', () => onError?.());
    return {
      el: v,
      sync(t, playing, rate = 1) {
        if (v.readyState < 1) return;
        const inRange = t >= 0 && (!v.duration || t <= v.duration);
        if (!playing || !inRange) {
          if (!v.paused) v.pause();
          if (inRange && Math.abs(v.currentTime - t) > 0.04) v.currentTime = t;
          return;
        }
        if (v.paused) { v.currentTime = t; v.playbackRate = rate; v.play().catch(() => {}); return; }
        const drift = v.currentTime - t;
        if (Math.abs(drift) > 0.3) { v.currentTime = t; v.playbackRate = rate; return; }
        v.playbackRate = Math.max(0.5, Math.min(2, rate * (1 - drift * 0.5)));
      },
      destroy() { v.pause(); v.removeAttribute('src'); v.load(); }
    };
  }
  const p = youtubePlayer(host, id, onError);
  p.sound({ muted: true, volume: 0 });
  let lastSeek = 0;
  return {
    el: null,
    sync(t, playing) {
      const now = performance.now();
      if (t < 0) { if (!p.paused) p.pause(); return; }
      if (!playing) {
        if (!p.paused) p.pause();
        if (Math.abs(p.time - t) > 0.25 && now - lastSeek > 250) { p.seek(t); lastSeek = now; }
        return;
      }
      if (p.paused) { p.seek(t); p.play(); lastSeek = now; return; }
      if (Math.abs(p.time - t) > 0.5 && now - lastSeek > 1500) { p.seek(t); lastSeek = now; }
    },
    destroy() { p.destroy(); }
  };
}

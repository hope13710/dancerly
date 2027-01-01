// One clock for a piece. With a choreo video or song, the media element is the clock (what you hear is the time);
// without, a plain timer runs over the formations. Listeners hear every frame while playing and every seek.
export function createClock({ length = () => 10 } = {}) {
  let media = null;
  let t = 0;
  let playing = false;
  let last = 0;
  let frame = 0;
  const listeners = new Set();
  const emit = () => listeners.forEach((fn) => fn(time(), playing));
  const time = () => (media ? media.currentTime : t);

  function loop(now) {
    if (!playing) return;
    if (!media) {
      t += (now - last) / 1000;
      last = now;
      if (t >= length()) { t = length(); pause(); emit(); return; }
    }
    emit();
    frame = requestAnimationFrame(loop);
  }
  function play() {
    if (playing) return;
    if (!media && t >= length() - 0.05) t = 0;
    playing = true;
    last = performance.now();
    if (media) media.play().catch(() => { playing = false; emit(); });
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(loop);
    emit();
  }
  function pause() {
    playing = false;
    cancelAnimationFrame(frame);
    if (media && !media.paused) media.pause();
    emit();
  }
  function seek(to) {
    const max = media && Number.isFinite(media.duration) ? media.duration : Math.max(length(), to);
    const v = Math.max(0, Math.min(max, to));
    if (media) media.currentTime = v; else t = v;
    emit();
  }
  function attach(el) {
    if (media) media.removeEventListener('ended', onEnded);
    const at = time();
    media = el;
    if (media) {
      media.addEventListener('ended', onEnded);
      const go = () => { media.currentTime = Math.min(at, media.duration || at); emit(); };
      if (media.readyState >= 1) go(); else media.addEventListener('loadedmetadata', go, { once: true });
    } else t = at;
  }
  function onEnded() { playing = false; cancelAnimationFrame(frame); emit(); }

  return {
    play, pause, seek, attach,
    toggle: () => (playing ? pause() : play()),
    get time() { return time(); },
    get playing() { return playing; },
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    destroy() { pause(); listeners.clear(); }
  };
}

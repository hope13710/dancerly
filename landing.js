// Landing page: nav, signed-in state, and the small product animations.
import { rememberSource } from '/app/source.js';
import { keepBrandName } from '/app/brand-name.js';
rememberSource(); // ?ref=ig_dm etc., so a signup days later is still credited
keepBrandName(); // so a browser translator doesn't turn the name into "dance-like"
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// Analytics: events land in window.dataLayer so any tag manager can pick them up later.
window.dataLayer = window.dataLayer || [];
const track = (event, props = {}) => window.dataLayer.push({ event, ...props, ts: Date.now() });
$$('[data-cta]').forEach((a) => a.addEventListener('click', () => track('cta_click', { cta: a.dataset.cta })));

// ---------- Already signed in on this device? Offer the app and Log out ----------
function signedIn() {
  try {
    const raw = localStorage.getItem('sb-egkwjdwfzuslyrhuzkmq-auth-token');
    return Boolean(raw && JSON.parse(raw)?.refresh_token);
  } catch {
    return false;
  }
}
// The header, hero and closing buttons switch by CSS (html.signed-in, set in <head>); the footer links switch here.
if (signedIn()) {
  document.documentElement.classList.add('signed-in');
  $$('[data-auth-login]').forEach((a) => { a.textContent = 'Log out'; a.href = '/app/logout'; a.dataset.cta = 'logout'; });
  const footerApp = $('[data-footer-app]');
  if (footerApp) { footerApp.textContent = 'Open dancerly'; footerApp.href = '/app'; }
}

// ---------- English-only page ----------
document.documentElement.lang = 'en';

// ---------- Nav ----------
const nav = $('[data-nav]');
const menu = $('[data-menu]');
const toggle = $('[data-menu-toggle]');
function setMenu(open) {
  menu.classList.toggle('open', open);
  nav.classList.toggle('menu-open', open);
  toggle.setAttribute('aria-expanded', String(open));
  toggle.setAttribute('aria-label', open ? 'Close menu' : 'Open menu');
}
const menuOpen = () => menu.classList.contains('open');
toggle.addEventListener('click', () => setMenu(!menuOpen()));
$$('a', menu).forEach((a) => a.addEventListener('click', () => setMenu(false)));
// Closes the usual ways: Esc, a tap on the dimmed page below, or the screen growing past phone size.
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && menuOpen()) { setMenu(false); toggle.focus(); } });
// The dim layer belongs to the menu (so the tap doesn't also hit a link underneath): a tap below the menu's panel closes it.
menu.addEventListener('click', (e) => { if (e.target === menu && e.clientY > menu.getBoundingClientRect().bottom) setMenu(false); });
matchMedia('(max-width: 680px)').addEventListener('change', (e) => { if (!e.matches) setMenu(false); });
// The page behind an open menu stays put. Scroll input is blocked rather than the page frozen with overflow:hidden,
// which knocked the sticky header and the menu off screen when the menu was opened partway down the page.
const holdPage = (e) => { if (menuOpen()) e.preventDefault(); };
document.addEventListener('touchmove', holdPage, { passive: false });
document.addEventListener('wheel', holdPage, { passive: false });
const SCROLL_KEYS = new Set([' ', 'PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown']);
document.addEventListener('keydown', (e) => { if (menuOpen() && SCROLL_KEYS.has(e.key) && !e.target.closest?.('input, textarea, select, button, a')) e.preventDefault(); });

window.addEventListener('scroll', () => nav.classList.toggle('scrolled', window.scrollY > 8), { passive: true });

// The header's Start free (Open dancerly when signed in) shows only when no other main button is on screen: it fades in
// once you've scrolled past the hero's button, and out again while the closing band's button is in view.
const heroCta = $('[data-hero-cta]');
const finalCta = $('.final-card .hero-cta');
if (!heroCta || !('IntersectionObserver' in window)) nav.classList.add('cta-on');
else {
  let pastHero = false;
  let finalInView = false;
  const paintCta = () => nav.classList.toggle('cta-on', pastHero && !finalInView);
  new IntersectionObserver(([e]) => { pastHero = !e.isIntersecting && e.boundingClientRect.top < 0; paintCta(); }).observe(heroCta);
  if (finalCta) new IntersectionObserver(([e]) => { finalInView = e.isIntersecting; paintCta(); }).observe(finalCta);
}

// Product modules play their little animation once, when they're mostly on screen.
const played = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue;
    entry.target.classList.add('play');
    played.unobserve(entry.target);
  }
}, { threshold: 0.45 });
$$('[data-play]').forEach((el) => (reducedMotion ? el.classList.add('play', 'still') : played.observe(el)));


// ---------- Hero: pin → sketch → loop → fixed, on a gentle loop while visible ----------
const demo = $('[data-hero-demo]');
const typed = $('[data-hero-typed]');
const NOTE = '@Maya reach all the way out on the arm hit…';
let step = 0;
let typing = 0;
let visible = true;
// The stage plays one rehearsal clip (generated with Higgsfield). "Take 2" is the wide shot where the note lands;
// "Take 3" is the later push-in, standing in for the next take.
const video = $('[data-hero-video]');
const MOMENT = 1.4; // the arm hit the note is about
const LOOP = [1.0, 2.0];
const NEXT_TAKE = [3.6, 7.2];
const DURATION = 7.3;
// The clip stands in for 1:12–1:19 of a 2:57 song, so the timeline reads like a real practice video.
const OFFSET = 72;
const LENGTH = 177;
const clock = (t) => `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
// The summary follows the take on screen: Take 3 fixes the note pinned on Take 2.
const TAKE_SUMMARY = [{ take: 'Take 2', fixed: '3', open: '2' }, { take: 'Take 3', fixed: '4', open: '1' }];
function useTake(n) {
  $$('[data-hero-takes] span').forEach((s, i) => s.classList.toggle('on', i === n));
  $$('[data-hero-sum]').forEach((el) => { el.textContent = TAKE_SUMMARY[n][el.dataset.heroSum]; });
}
function stageFor(s) {
  if (!video) return;
  video.playbackRate = s === 2 ? 0.5 : 1;
  const at = (t, play) => {
    const go = () => { video.currentTime = t; if (play && !reducedMotion) video.play().catch(() => {}); else video.pause(); };
    if (video.readyState >= 1) go(); else video.addEventListener('loadedmetadata', go, { once: true });
  };
  if (s === 3) { useTake(1); at(NEXT_TAKE[0], true); return; }
  useTake(0);
  if (s === 0) at(0.2, true); // plays up to the moment, then holds there while the note is typed and sketched
  else if (s === 2) at(LOOP[0], true);
  else at(MOMENT, false);
}
if (video) {
  const now = $('[data-hero-now]');
  const fill = $('[data-hero-fill]');
  const head = $('[data-hero-head]');
  const badge = $('[data-hero-time]');
  const draw = () => {
    const t = video.currentTime;
    if (step === 0 && t >= MOMENT) { video.pause(); video.currentTime = MOMENT; }
    if (step === 2 && t >= LOOP[1]) video.currentTime = LOOP[0];
    if (step === 3 && t >= NEXT_TAKE[1]) video.currentTime = NEXT_TAKE[0];
    const at = OFFSET + Math.min(video.currentTime, DURATION);
    const share = at / LENGTH;
    fill.style.transform = `scaleX(${share})`;
    head.style.left = `${share * 100}%`;
    now.textContent = clock(at);
    badge.textContent = `${clock(at)}.${Math.floor((at % 1) * 10)}`;
  };
  // The timeline only redraws while the video plays (it pauses off screen), and once after any jump.
  let frame = 0;
  const loop = () => { draw(); frame = requestAnimationFrame(loop); };
  video.addEventListener('play', () => { cancelAnimationFrame(frame); loop(); });
  video.addEventListener('pause', () => { cancelAnimationFrame(frame); draw(); });
  video.addEventListener('seeked', draw);
  video.addEventListener('loadedmetadata', draw);
}

let toolTimer = 0;
function pickTool(tool, color) {
  document.querySelectorAll('[data-hero-skbar] [data-tool]').forEach((el) => el.classList.toggle('on', el.dataset.tool === tool));
  document.querySelectorAll('[data-hero-skbar] [data-c]').forEach((el) => el.classList.toggle('on', el.dataset.c === color));
}
function show(next) {
  step = next;
  stageFor(step);
  demo.dataset.step = String(step);
  // Step 0 (typing + sketching) and 1 (pinned) are one chapter: "Note it and sketch it".
  $$('[data-hero-step]').forEach((b) => { const on = Number(b.dataset.heroStep) === Math.max(1, step); b.classList.toggle('on', on); b.setAttribute('aria-current', on ? 'step' : 'false'); });
  clearInterval(typing);
  clearTimeout(toolTimer);
  typed.textContent = '';
  if (step === 0) {
    // Draw the sketch from scratch alongside the typing, including the very first time.
    $$('.hero-app .sk').forEach((sk) => {
      sk.style.transition = 'none';
      sk.style.strokeDashoffset = '400';
      sk.getBoundingClientRect();
      sk.style.transition = '';
      sk.style.strokeDashoffset = '';
    });
    // The toolbar follows the drawing: circle in yellow first, then the arrow in red.
    pickTool('circle', 'y');
    toolTimer = setTimeout(() => pickTool('arrow', 'r'), 1550);
    let i = 0;
    typing = setInterval(() => { const note = NOTE; typed.textContent = note.slice(0, (i += 1)); if (i >= note.length) clearInterval(typing); }, 45);
  }
}
if (reducedMotion) show(3);
else {
  // The demo plays on its own until someone takes over: picking a step stays on that step, and Pause stops it
  // (anything that moves on its own for more than a few seconds needs a way to stop it).
  let auto = true;
  let stopped = false; // paused with the button: nothing moves until Play
  let timer = 0;
  const DURATIONS = [3400, 2200, 3400, 3000];
  const pauseBtn = $('[data-hero-pause]');
  const LABEL = { pause: 'Pause demo', play: 'Play demo' };
  const paintPause = () => {
    const label = LABEL[auto ? 'pause' : 'play'];
    pauseBtn.setAttribute('aria-pressed', String(!auto));
    if (!auto) chips.forEach((c) => c.classList.remove('run')); // the bar only runs while the demo does
    pauseBtn.setAttribute('aria-label', label);
  };
  const chips = $$('[data-hero-step]');
  const runChip = () => {
    if (step === 1) return; // chip 1 is already running from step 0
    const chip = chips[Math.max(1, step) - 1];
    chips.forEach((c) => c.classList.remove('run'));
    if (!auto || reducedMotion) return;
    void chip.offsetWidth; // restart the bar
    chip.style.setProperty('--run', `${step === 0 ? DURATIONS[0] + DURATIONS[1] : DURATIONS[step]}ms`);
    chip.classList.add('run');
  };
  const schedule = () => {
    clearTimeout(timer);
    if (!auto) { chips.forEach((c) => c.classList.remove('run')); return; }
    runChip();
    timer = setTimeout(() => {
      if (visible && !document.hidden) show((step + 1) % 4);
      schedule();
    }, DURATIONS[step]);
  };
  new IntersectionObserver(([entry]) => {
    visible = entry.isIntersecting;
    // Off screen, the video rests.
    if (!visible) video?.pause(); else if (step !== 1 && !stopped) video?.play().catch(() => {});
  }, { threshold: 0.2 }).observe(demo);
  // Coming back to this page (Back from the app restores it from memory, paused) or to this tab: nothing
  // above fires, since the demo never left the screen. Pick it up where it was, unless someone paused it.
  const resume = () => {
    if (document.hidden || !visible || stopped || !video) return;
    if (step !== 1 && video.paused) video.play().catch(() => {});
    if (auto) schedule();
  };
  window.addEventListener('pageshow', (e) => { if (e.persisted) resume(); });
  document.addEventListener('visibilitychange', resume);
  show(0);
  schedule();
  $$('[data-hero-step]').forEach((b) => b.addEventListener('click', () => {
    const n = Number(b.dataset.heroStep);
    auto = false;
    stopped = false;
    clearTimeout(timer);
    show(n === 1 ? 0 : n);
    paintPause();
    track('hero_step_click', { step: n });
  }));
  pauseBtn.addEventListener('click', () => {
    if (auto) {
      auto = false;
      stopped = true;
      clearTimeout(timer);
      clearInterval(typing);
      video?.pause();
      track('hero_demo_pause');
    } else {
      auto = true;
      stopped = false;
      if (step !== 1) video?.play().catch(() => {});
      schedule();
    }
    paintPause();
  });
  paintPause();
}



// Team cards: a sideways carousel. Arrows (wider screens) and dots (phones) move a card at a time; at either end
// the arrow that can't go further is disabled.
{
  const row = document.querySelector('.bento-projects');
  if (row) {
    const tiles = [...row.children];
    const pos = (t) => t.offsetLeft - tiles[0].offsetLeft; // the scroll position that lines card t up at the start
    const [prev, next] = [$('[data-car="-1"]'), $('[data-car="1"]')];
    const go = (dir) => {
      const x = row.scrollLeft;
      const to = dir > 0 ? tiles.find((t) => pos(t) > x + 8) : [...tiles].reverse().find((t) => pos(t) < x - 8);
      row.scrollTo({ left: to ? pos(to) : dir > 0 ? row.scrollWidth : 0 });
    };
    prev?.addEventListener('click', () => go(-1));
    next?.addEventListener('click', () => go(1));
    const arrows = () => {
      if (!prev || !next) return;
      prev.disabled = row.scrollLeft <= 4;
      next.disabled = row.scrollLeft + row.clientWidth >= row.scrollWidth - 4;
    };
    const dots = document.createElement('div');
    dots.className = 'swipe-dots';
    dots.setAttribute('aria-label', 'Team features');
    tiles.forEach((tile, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.setAttribute('aria-label', `Show card ${i + 1} of ${tiles.length}`);
      b.addEventListener('click', () => row.scrollTo({ left: pos(tile) }));
      dots.append(b);
    });
    row.after(dots);
    const paint = () => {
      const x = row.scrollLeft;
      let cur = 0;
      tiles.forEach((t, i) => { if (pos(t) <= x + 8) cur = i; });
      if (x + row.clientWidth >= row.scrollWidth - 4) cur = tiles.length - 1;
      [...dots.children].forEach((d, i) => d.setAttribute('aria-current', String(i === cur)));
      arrows();
    };
    row.addEventListener('scroll', paint, { passive: true });
    addEventListener('resize', paint, { passive: true });
    paint();
    // Mouse: grab and drag the row, as with a finger. It only counts as a drag past 5px, so clicks inside a card still
    // work; on release it settles on the nearest card, or the next one over when flung past 60px.
    let drag = null;
    row.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse' || e.button !== 0) return;
      drag = { x: e.clientX, left: row.scrollLeft, moved: false, id: e.pointerId };
    });
    row.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dx = e.clientX - drag.x;
      if (!drag.moved) {
        if (Math.abs(dx) < 5) return;
        drag.moved = true;
        row.setPointerCapture(e.pointerId);
        row.classList.add('dragging');
      }
      row.scrollLeft = drag.left - dx;
    });
    const drop = (e) => {
      if (!drag || e.pointerId !== drag.id) return;
      const { moved, left } = drag;
      drag = null;
      if (!moved) return;
      row.classList.remove('dragging');
      const x = row.scrollLeft, dx = left - x;
      let to = tiles.reduce((best, t) => (Math.abs(pos(t) - x) < Math.abs(pos(best) - x) ? t : best), tiles[0]);
      if (Math.abs(dx) > 60 && Math.abs(pos(to) - left) < 8) {
        const i = tiles.indexOf(to) + (dx < 0 ? 1 : -1);
        to = tiles[Math.max(0, Math.min(tiles.length - 1, i))];
      }
      row.scrollTo({ left: pos(to) });
      // the click that ends a drag doesn't open anything inside the card
      const swallow = (c) => { c.preventDefault(); c.stopPropagation(); };
      row.addEventListener('click', swallow, { capture: true, once: true });
      setTimeout(() => row.removeEventListener('click', swallow, { capture: true }), 0);
    };
    row.addEventListener('pointerup', drop);
    row.addEventListener('pointercancel', drop);
    row.addEventListener('dragstart', (e) => e.preventDefault());
  }
}

// Formations demo: the app's own stage and timeline, loaded when the section comes near (landing-fm.js).
{
  const root = document.querySelector('[data-fm-demo]');
  if (root) {
    const io = new IntersectionObserver(([e]) => {
      if (!e.isIntersecting) return;
      io.disconnect();
      import('/landing-fm.js').then(({ mountFormations }) => mountFormations(root, { autoplay: !reducedMotion }));
    }, { rootMargin: '600px 0px' });
    io.observe(root);
  }
}

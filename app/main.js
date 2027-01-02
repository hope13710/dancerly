import { cols, detectSchema, schema } from './client.js';
import { sb, $, $$, esc, initials, toast, friendlyError, dialog, actionSheet, GOOGLE_ENABLED, GOOGLE_G, avatar, projectMark, rememberPhotos, uploadImage, Unavailable, isMissingRow } from './client.js';
import { mountReview } from './review.js';
import { ctx } from './ctx.js';
import { keepBrandName } from './brand-name.js';
import { renderWelcome, markSeen, sampleOnReturn, markSampleSeen } from './onboarding.js';
import { openHelp } from './help.js';
import { rememberSource, signupSource } from './source.js';
import { startMonitoring, setMonitoredUser, reportFailure } from './monitor.js';
import { renderDeleteAccount } from './views/delete-account.js';
import { renderTrash } from './views/trash.js';
import { renderHome } from './views/home.js';
import { renderInbox } from './views/inbox.js';
import { renderFeedback } from './views/feedback.js';
import { renderPeople, renderPerson } from './views/people.js';
import { renderSettings } from './views/settings.js';
import { renderProjectRecaps, renderRecap, renderMyRecaps } from './views/recaps.js';
import { renderProjectRequests, renderRequest, newRequest } from './views/requests.js';
import { renderQueue, unseenVideos } from './views/queue.js';
import { hasTeammates, noSample } from './views/shared.js';
import { renderCalendar, editEvent } from './views/calendar.js';
import { openSearch } from './views/search.js';
import { renderShared } from './views/share.js';
import { renderProjectPages, renderPage } from './views/pages.js';
import { renderProjectOverview } from './views/overview.js';
import { renderPractice, chooseChoreo } from './views/practice.js';
import { renderFormations } from './views/formations.js';
import { newRecap } from './views/recaps.js';
import { renderProjects, createProject, renderProject, renderProjectNotes, renderProjectPeople, renderProjectSettings, createVideo, showInvite } from './views/project.js';
import { ic } from './icons.js';
import { skeletonHtml } from './skeleton.js';
import { offerInstall, noteOpenDay, paintEntries } from './install.js';
import { watchForUpdates, reloadIfUpdated } from './update.js';

const view = $('[data-view]');
// Home Screen app: the launch picture (index.html, .boot) fades out once the first screen or its skeleton is drawn.
const boot = document.querySelector('[data-boot]');
if (boot) {
  const done = () => { if (!boot.isConnected) return; boot.classList.add('done'); setTimeout(() => boot.remove(), 250); };
  new MutationObserver((_, watcher) => { if (view.childElementCount) { watcher.disconnect(); done(); } }).observe(view, { childList: true });
  setTimeout(done, 6000); // never stuck on it
}
const state = { session: null, profile: null, cleanup: null, authError: null, recovering: false, projects: [] };
// Add to Home Screen (install.js): offered once on phones, right after an upload or on the third day of use.
window.addEventListener('dancerly:uploaded', () => offerInstall('upload'));
queueMicrotask(paintEntries); // the account menu's Install app, once the page is up
watchForUpdates(); // a deploy since this page loaded: switch over on the next page change (update.js)
let openDayNoted = false;
// Bumped on every navigation, so a slow page's placeholder never lands on the page that replaced it.
let routeTicket = 0;
const SKELETON_DELAY_MS = 250;

// ---------- Routing ----------
const routes = [
  { re: /^\/app\/login\/?$/, render: renderLogin, open: true },
  // Used by the landing page's Log out link.
  { re: /^\/app\/logout\/?$/, render: async () => { await sb.auth.signOut(); location.replace('/'); }, open: true },
  { re: /^\/app\/reset\/?$/, render: renderReset, open: true },
  { re: /^\/app\/join\/([a-f0-9]{6,64})\/?$/, render: renderJoin, open: true },
  { re: /^\/app\/s\/([0-9a-f]{36})\/?$/, render: renderShared, open: true },
  { re: /^\/app\/p\/([0-9a-f-]{36})\/v\/([0-9a-f-]{36})\/?$/, render: (projectId, videoId) => mountReview({ projectId, videoId, me: state.session.user, view, navigate, setCrumbs }) },
  { re: /^\/app\/p\/([0-9a-f-]{36})\/?$/, render: renderProject },
  { re: /^\/app\/p\/([0-9a-f-]{36})\/notes\/?$/, render: renderProjectNotes },
  { re: /^\/app\/p\/([0-9a-f-]{36})\/people\/?$/, render: renderProjectPeople },
  { re: /^\/app\/p\/([0-9a-f-]{36})\/recaps\/?$/, render: renderProjectRecaps },
  { re: /^\/app\/p\/([0-9a-f-]{36})\/overview\/?$/, render: renderProjectOverview },
  // The count sheet is gone: its sections live in Practice.
  { re: /^\/app\/p\/([0-9a-f-]{36})\/counts\/?$/, render: (id) => navigate(`/app/p/${id}/practice`, { replace: true }) },
  { re: /^\/app\/p\/([0-9a-f-]{36})\/practice\/?$/, render: renderPractice },
  { re: /^\/app\/p\/([0-9a-f-]{36})\/formations\/?$/, render: renderFormations },
  { re: /^\/app\/p\/([0-9a-f-]{36})\/pages\/?$/, render: renderProjectPages },
  { re: /^\/app\/p\/([0-9a-f-]{36})\/pages\/([0-9a-f-]{36})\/?$/, render: renderPage },
  { re: /^\/app\/p\/([0-9a-f-]{36})\/requests\/?$/, render: renderProjectRequests },
  { re: /^\/app\/p\/([0-9a-f-]{36})\/requests\/([0-9a-f-]{36})\/?$/, render: renderRequest },
  { re: /^\/app\/p\/([0-9a-f-]{36})\/calendar\/?$/, render: (id) => renderCalendar(id) },
  { re: /^\/app\/welcome\/?$/, render: renderWelcome },
  { re: /^\/app\/trash\/?$/, render: renderTrash },
  { re: /^\/app\/account\/delete\/?$/, render: renderDeleteAccount },
  { re: /^\/app\/queue\/?$/, render: renderQueue },
  { re: /^\/app\/calendar\/?$/, render: () => renderCalendar(null) },
  { re: /^\/app\/recaps\/([0-9a-f-]{36})\/?$/, render: renderRecap },
  { re: /^\/app\/me\/recaps\/?$/, render: renderMyRecaps },
  { re: /^\/app\/p\/([0-9a-f-]{36})\/settings\/?$/, render: renderProjectSettings },
  { re: /^\/app\/projects\/?$/, render: renderProjects },
  { re: /^\/app\/inbox\/?$/, render: renderInbox },
  { re: /^\/app\/feedback\/?$/, render: renderFeedback },
  { re: /^\/app\/people\/?$/, render: renderPeople },
  { re: /^\/app\/people\/([0-9a-f-]{36})\/?$/, render: renderPerson },
  // Insights live in each project's Overview now ("How it's going"): the old page opens the project's Overview.
  { re: /^\/app\/insights\/?$/, render: async () => { await state.projectsReady; const wanted = new URLSearchParams(location.search).get('project'); const real = state.projects.filter((p) => !p.is_sample); const id = wanted || (real.length === 1 ? real[0].id : null); navigate(id ? `/app/p/${id}/overview` : '/app/projects', { replace: true }); } },
  { re: /^\/app\/settings(?:\/([a-z]+))?\/?$/, render: (section) => renderSettings(section) },
  // The design system (tokens and components), for whoever builds the next screen. Not linked from the app.
  { re: /^\/app\/_ui\/?$/, render: async () => (await import('./views/styleguide.js')).renderStyleguide() },
  { re: /^\/app\/me\/?$/, render: renderMe },
  { re: /^\/app\/?$/, render: renderHome }
];

// Each history entry remembers where it was opened from (path and that page's name), and the page it leaves
// remembers how far it was scrolled. The phone back link uses the first (setCrumbs, backContext); the browser's
// back button uses the second (route). A refresh keeps both; a link opened fresh has neither.
export function navigate(path, { replace = false } = {}) {
  const here = location.pathname + location.search;
  // A dialog that just closed leaves its history entry behind for a moment: the new page takes that entry's
  // place, and still counts as opened from the page under the dialog.
  const overDialog = Boolean(history.state?.modal);
  const opened = !replace || overDialog;
  if (!replace && !overDialog) history.replaceState({ ...(history.state || {}), scrollY: window.scrollY }, '');
  const from = opened ? here : history.state?.from;
  const fromLabel = opened ? document.querySelector('[data-crumbs] b:last-of-type')?.textContent.trim() : history.state?.fromLabel;
  history[replace || overDialog ? 'replaceState' : 'pushState'](from && from !== path ? { from, fromLabel } : {}, '', path);
  route();
}
// Back closes an open dialog or sheet first (browser back, Android's back button, iPhone's swipe), as native
// sheets do, instead of leaving the page underneath. Every dialog opens with showModal, so it's handled here once.
let skipPops = 0;
const nativeShowModal = HTMLDialogElement.prototype.showModal;
HTMLDialogElement.prototype.showModal = function showModal() {
  nativeShowModal.call(this);
  if (!history.state?.modal) history.pushState({ ...(history.state || {}), modal: true }, '');
  this.addEventListener('close', () => {
    // Closed with a button or Escape: drop the entry it added, unless another dialog took over or a page opened.
    setTimeout(() => {
      if (history.state?.modal && !document.querySelector('dialog[open]')) { skipPops += 1; history.back(); }
    }, 0);
  }, { once: true });
};
window.addEventListener('popstate', () => {
  if (skipPops) { skipPops -= 1; return; }
  const open = [...document.querySelectorAll('dialog[open]')].pop();
  if (open) { open.close(); return; }
  route({ restoreScroll: true });
});
setInterval(() => {
  const id = location.pathname.match(/^\/app\/p\/([0-9a-f-]{36})/)?.[1];
  if (id && document.visibilityState === 'visible' && state.projects.some((p) => p.id === id && p.is_sample)) markSampleSeen();
}, 60e3);
// A person's name or photo inside a row that's itself a link (see personLink): open their profile, not the row.
const openPerson = (event) => {
  const el = event.target.closest('[data-person]');
  if (!el) return false;
  event.preventDefault();
  event.stopPropagation();
  navigate(`/app/people/${el.dataset.person}`);
  return true;
};
document.addEventListener('click', openPerson, true);
// The same for any other link inside a row link (Practice it on a note row).
const openInner = (event) => {
  const el = event.target.closest('[data-inner-href]');
  if (!el) return;
  event.preventDefault();
  event.stopPropagation();
  navigate(el.dataset.innerHref);
};
document.addEventListener('click', openInner, true);
document.addEventListener('keydown', (event) => { if ((event.key === 'Enter' || event.key === ' ') && event.target.matches?.('[data-inner-href]')) openInner(event); }, true);
document.addEventListener('keydown', (event) => { if (event.key === 'Enter' && event.target.matches?.('[data-person]')) openPerson(event); }, true);
document.addEventListener('click', (event) => {
  const link = event.target.closest('a[data-link]');
  if (!link || event.metaKey || event.ctrlKey || event.shiftKey) return;
  event.preventDefault();
  // The phone back link, pointing at the page this one was opened from, goes back like the browser's Back:
  // opening that page anew would make it think it was opened from here, and the two would point at each other.
  if (link.hasAttribute('data-back') && link.dataset.returns === '1' && history.state?.from === link.getAttribute('href')) { history.back(); return; }
  // data-replace: tabs inside one screen (Take 1, Take 2) switch in place, so Back leaves the screen.
  navigate(link.getAttribute('href'), { replace: link.hasAttribute('data-replace') });
});
// Next-step buttons on empty pages (Upload a video, Invite people).
document.addEventListener('click', async (event) => {
  const el = event.target.closest('[data-start-action]');
  if (el) startAction(el.dataset.startAction, el);
  // Invite, pressed in the sample: its teammates aren't real, so the invite goes to one of your own projects.
  if (event.target.closest('[data-sample-invite]')) {
    const own = state.projects.some((p) => !p.is_sample);
    const ok = await dialog({
      title: 'Invites work in your own projects',
      body: own ? 'The sample is just for trying things out, and its teammates aren’t real. Invite your team to one of your own projects instead.' : 'The sample is just for trying things out, and its teammates aren’t real. Create a project for your team, then invite them with one link.',
      confirm: own ? 'Invite to my project' : 'Create a project'
    });
    if (ok) startAction('invite');
  }
});

async function route({ restoreScroll = false } = {}) {
  // A newer version is out and nothing's in progress: load this page fresh from it instead.
  if (reloadIfUpdated()) return;
  if (state.cleanup) { state.cleanup(); state.cleanup = null; }
  const path = location.pathname;
  const match = routes.map((r) => ({ r, m: path.match(r.re) })).find((x) => x.m);
  if (!match) return navigate('/app', { replace: true });
  if (!match.r.open && !state.session) {
    return navigate(`/app/login?next=${encodeURIComponent(path + location.search)}`, { replace: true });
  }
  if ((!match.r.open || (match.r.render === renderShared && state.session)) && !state.profile) return renderName();
  renderChrome();
  // Views that list projects wait on this; the sidebar repaints when it lands.
  state.projectsReady = refreshNav();
  // The sample, opened again after a while with changes in it: a fresh one first (it navigates there itself).
  const inProject = path.match(/^\/app\/p\/([0-9a-f-]{36})/)?.[1];
  if (inProject && state.session) {
    // Whether it's the sample only needs the list from the last page when this project is in it (being the sample
    // never changes); otherwise (the first page, a project just joined, another account) it waits for the fresh one.
    if (!(state.projectsFor === state.session.user.id && state.projects.some((p) => p.id === inProject))) await state.projectsReady;
    const sample = state.projects.find((p) => p.id === inProject && p.is_sample && p.created_by === state.session.user.id);
    if (sample && await sampleOnReturn(sample.id)) return;
  }
  if (state.profile) refreshUnread();
  // Loading: nothing for the first moment (most pages are ready by then, so nothing flashes), then a placeholder
  // shaped like the page that's coming. Screen readers hear "Loading…" once.
  const ticket = ++routeTicket;
  view.innerHTML = '';
  view.setAttribute('aria-busy', 'true');
  const placeholder = skeletonHtml(path);
  const timer = setTimeout(() => {
    if (ticket !== routeTicket || view.childElementCount) return; // the page drew itself already
    view.innerHTML = `${placeholder}<p class="sr-only" role="status">Loading…</p>`;
  }, SKELETON_DELAY_MS);
  try {
    const cleanup = (await match.r.render(...match.m.slice(1))) || null;
    // Someone moved on while this page was still loading: tidy it up now, the next page's route() never saw it.
    if (ticket !== routeTicket) { cleanup?.(); return; }
    state.cleanup = cleanup;
    if (state.session && !openDayNoted && !document.body.classList.contains('is-onboarding')) { openDayNoted = true; noteOpenDay(); }
    // Phones: keep the current tab in view when a tab row scrolls sideways.
    document.querySelector('.tabs a[aria-current]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
    // Back to a list: where you were in it. A new page starts at the top.
    const y = restoreScroll ? history.state?.scrollY : 0;
    requestAnimationFrame(() => window.scrollTo(0, y || 0));
  } catch (error) {
    if (ticket !== routeTicket) return; // an old page failing doesn't get to cover the new one
    // Something that isn't there anymore (an old link, a deleted page, a project you left) isn't a failure: say so,
    // with the way back, and refresh the sidebar in case a project in it is gone.
    if (error instanceof Unavailable || isMissingRow(error)) {
      const u = error instanceof Unavailable ? error : new Unavailable('This isn’t available anymore', 'It may have been deleted, or you no longer have access to it.');
      view.innerHTML = `<section class="page"><div class="empty"><h2>${esc(u.message)}</h2><p>${esc(u.body)}</p><div class="empty-actions"><a class="btn primary" href="${u.back[0]}" data-link>${esc(u.back[1])}</a></div></div></section>`;
      setCrumbs([[u.back[1].replace(/^(Back to|Go to) /, ''), u.back[0]], ['Not available']]);
      refreshNav();
      return;
    }
    // Pages that fail to load are reported, so we hear about it before anyone has to tell us.
    reportFailure('page', error, { step: path.replace(/[0-9a-f-]{36}/g, ':id') });
    view.innerHTML = `<div class="empty"><h2>Couldn’t load this page</h2><p>${esc(friendlyError(error))}</p><div class="empty-actions"><button class="btn primary" type="button" data-retry>Try again</button><a class="btn" href="/app" data-link>Back to Home</a></div></div>`;
    view.querySelector('[data-retry]')?.addEventListener('click', () => route());
  } finally {
    clearTimeout(timer);
    if (ticket === routeTicket) { view.removeAttribute('aria-busy'); tabsOverflow(); pinPlayers(); }
  }
}

// On a phone held upright the player stays pinned while the notes scroll, but only while it leaves room for
// them: with the formations stage open it can be most of the screen, and then the page scrolls as usual.
const pinWatch = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => entries.forEach((e) => fitPin(e.target))) : null;
function fitPin(col) {
  const sampleH = document.querySelector('.sample-bar:not([hidden])')?.offsetHeight || 0;
  document.documentElement.style.setProperty('--sample-h', `${sampleH}px`); // the player pins under the sample bar, not behind it
  const room = innerHeight - (document.querySelector('.topbar')?.offsetHeight || 60) - sampleH;
  col.classList.toggle('no-pin', col.offsetHeight > room * 0.62);
}
function pinPlayers() {
  for (const col of view.querySelectorAll('.player-col')) { fitPin(col); pinWatch?.observe(col); }
}
addEventListener('resize', () => view.querySelectorAll('.player-col').forEach(fitPin), { passive: true });

// A row of tabs wider than the phone: the current tab is scrolled into view, and a fade at the edge says there's more.
function tabsOverflow() {
  for (const row of view.querySelectorAll('.tabs.project-tabs')) {
    const mark = () => {
      row.classList.toggle('more-left', row.scrollLeft > 2);
      row.classList.toggle('more-right', row.scrollLeft + row.clientWidth < row.scrollWidth - 2);
    };
    const on = row.querySelector('[aria-current="page"]');
    if (on && row.scrollWidth > row.clientWidth) row.scrollLeft = Math.max(0, on.offsetLeft - 16);
    mark();
    if (!row.dataset.overflowWired) { row.dataset.overflowWired = '1'; row.addEventListener('scroll', mark, { passive: true }); addEventListener('resize', mark, { passive: true }); }
  }
}

// ---------- Header ----------
const PROJECT_TAB = /^\/app\/p\/([0-9a-f-]{36})(?:\/(?:notes|people|requests|overview|calendar|recaps|pages|settings))?\/?$/;
const NO_RETURN = /^\/app\/(?:login|logout|reset|welcome|join\/|s\/|account\/delete)/;
// Where the phone back link goes when this page was opened from another one, or null to use the parent.
// Not back down into a page under this one, not to a tab beside this one, and not to sign-in or welcome screens.
function backContext(parentHref) {
  const s = history.state;
  if (!s?.from || !s.fromLabel) return null;
  const from = s.from.split('?')[0].replace(/\/$/, '');
  const here = location.pathname.replace(/\/$/, '');
  if (from === here || from === parentHref.replace(/\/$/, '') || from.startsWith(`${here}/`) || NO_RETURN.test(from)) return null;
  const a = from.match(PROJECT_TAB), b = here.match(PROJECT_TAB);
  if (a && b && a[1] === b[1]) return null;
  return [s.fromLabel, s.from];
}
function setCrumbs(items) {
  // The browser tab says where you are ("Chorus run · dancerly"), so tabs, history, and bookmarks can tell pages apart.
  // A project's tabs add the project ("Notes · Spring Showcase"), so they don't read like the app-wide pages.
  const here = items.length ? items[items.length - 1][0] : '';
  const inProject = items.length >= 3 && PROJECT_TAB.test(location.pathname) ? ` · ${items[items.length - 2][0]}` : '';
  document.title = here ? `${here}${inProject} · dancerly` : 'dancerly';
  $('[data-crumbs]').innerHTML = items.map(([label, href]) => href ? `<a href="${href}" data-link>${esc(label)}</a>` : `<b>${esc(label)}</b>`).join('<i>/</i>');
  // On phones the breadcrumb is hidden; a back link to the nearest parent takes its place.
  let parent = [...items].reverse().find(([, href]) => href);
  // A project's tabs (Notes, People, Overview…) sit beside Videos, not under it: back leaves the project.
  if (parent && PROJECT_TAB.test(location.pathname) && !/^\/app\/p\/[0-9a-f-]{36}\/?$/.test(location.pathname)) parent = ['Projects', '/app/projects'];
  // Settings' sections are tabs side by side (and the first one is /app/settings itself): back leaves Settings,
  // to Me, where phones open it from.
  if (parent && /^\/app\/settings(?:\/[a-z]+)?\/?$/.test(location.pathname)) parent = ['Me', '/app/me'];
  // Opened from somewhere else (Inbox, Feedback, an assignment, a video…): back returns there, not to the parent.
  const opener = parent && backContext(parent[1]);
  const target = opener || parent;
  const back = $('[data-back]');
  back.dataset.returns = opener ? '1' : '';
  back.hidden = !target;
  document.body.classList.toggle('has-back', Boolean(target));
  if (target) { back.href = target[1]; back.innerHTML = `${ic('back')}${esc(target[0])}`; }
}
// Signed in: a sidebar on wide screens, a tab bar on phones. Both reach the same places and actions.
function renderChrome() {
  const signedIn = Boolean(state.session && state.profile);
  document.body.classList.toggle('signed-in', signedIn);
  // Signed out (log in, sign up), the logo leads back to the landing page; signed in, to Home.
  $$('a.brand').forEach((a) => { a.setAttribute('href', signedIn ? '/app' : '/'); a.toggleAttribute('data-link', signedIn); });
  // Detail screens (the review) get the whole phone screen; the back link leads out.
  document.body.classList.toggle('is-review', /\/v\/|\/(practice|formations)\/?$/.test(location.pathname));
  $('[data-sidebar]').hidden = !signedIn;
  $('[data-tabbar]').hidden = !signedIn;
  $('[data-bell]').hidden = !signedIn;
  if (signedIn) {
    $('[data-account-initials]').innerHTML = state.profile.avatar_url ? `<img src="${esc(state.profile.avatar_url)}" alt="" />` : esc(initials(state.profile.display_name));
    $('[data-account-name]').textContent = state.profile.display_name;
    $('[data-account-email]').textContent = state.session.user.email || '';
    paintNav();
  }
  setCrumbs([]);
}

function currentProjectId() {
  return location.pathname.match(/^\/app\/p\/([0-9a-f-]{36})/)?.[1] || null;
}

function paintNav() {
  const path = location.pathname.replace(/\/$/, '');
  const projectId = currentProjectId();
  const under = (prefix) => path === prefix || path.startsWith(`${prefix}/`);
  const current = {
    home: path === '/app',
    inbox: under('/app/inbox') || under('/app/queue'), // the review queue is an Inbox tab
    feedback: under('/app/feedback'),
    people: under('/app/people'),
    queue: under('/app/queue'),
    calendar: under('/app/calendar'),
    settings: under('/app/settings') || path === '/app/reset',
    trash: under('/app/trash'),
    'all-projects': path === '/app/projects',
    projects: path === '/app/projects' || Boolean(projectId),
    // Places only reachable from Me on a phone keep the Me tab lit.
    me: ['/app/me', '/app/inbox', '/app/queue', '/app/calendar', '/app/people', '/app/settings', '/app/reset', '/app/trash'].some(under)
  };
  $$('[data-nav]').forEach((a) => a.toggleAttribute('aria-current', Boolean(current[a.dataset.nav])));
  // Real projects up top; the sample sits apart, under its own label, so it never reads as real work.
  const link = (p) => `<a href="/app/p/${p.id}" data-link ${p.id === projectId ? 'aria-current="page"' : ''}>${projectMark(p, 'xs')}<span>${esc(p.title)}</span>${p.is_sample ? '<em class="side-tag">Sample</em>' : ''}</a>`;
  const real = state.projects.filter((p) => !p.is_sample);
  const sample = state.projects.find((p) => p.is_sample);
  $('[data-side-projects]').innerHTML = real.length ? real.map(link).join('') : '<p class="side-empty">No projects yet</p>';
  const side = $('[data-side-sample]');
  side.hidden = !sample;
  side.innerHTML = sample ? `<p class="side-label small">Try it out</p><nav class="side-projects">${link(sample)}</nav>` : '';
  paintSampleBar(sample && sample.id === projectId ? sample : null);
}

// Inside the sample, every screen says so — and offers the way out.
function paintSampleBar(sample) {
  const bar = $('[data-sample-bar]');
  document.body.classList.toggle('in-sample', Boolean(sample));
  bar.hidden = !sample;
  if (!sample) { bar.innerHTML = ''; return; }
  window.dispatchEvent(new CustomEvent('sample-visit'));
  const hasOwn = state.projects.some((p) => !p.is_sample);
  // The next real step: make a project, then put a video in it, then just get back to it.
  const graduated = Boolean(state.profile?.onboarding?.seen?.sample_graduated);
  const [cta, next, short] = !hasOwn ? ['Start my own project', 'project', 'Start my own'] : graduated ? ['Go to my projects', 'projects', 'My projects'] : ['Upload a video of my own', 'upload', 'Upload mine'];
  bar.innerHTML = `<span class="sample-dot" aria-hidden="true">${ic('sample', 'solo')}</span>
    <p><b><i class="sb-long">You’re in the sample project.</i><i class="sb-short">Sample</i></b> <span>Only you can see it. Try anything: nothing here reaches anyone, and it goes back to how it started when you come back later.</span></p>
    <span class="sample-actions"><button class="btn small primary" data-sample-own="${next}"><i class="sb-long">${cta}</i><i class="sb-short">${short}</i></button><button class="btn small ghost" data-reset-sample title="Put the sample back to how it started">Reset</button><a class="btn small ghost" href="/app" data-link aria-label="Exit sample"><i class="sb-long">Exit sample</i><i class="sb-short">Exit</i></a></span>`;
}

// Unread count for the Inbox badge (sidebar) and the bell (phones). Kept live by a realtime channel.
let inboxChannel = null;
async function refreshUnread() {
  if (!state.session) return;
  // The sample project's notifications never show in the Inbox, so they don't count either.
  await state.projectsReady;
  const { count } = await noSample(sb.from('notifications').select('id', { count: 'exact', head: true }).is('read_at', null));
  // The session ended (signed out, or it expired) while this was loading: nothing to count or listen for.
  if (!state.session) return;
  $$('[data-unread]').forEach((b) => { b.hidden = !count; b.textContent = count > 99 ? '99+' : String(count || ''); });
  if (!inboxChannel) {
    const uid = state.session.user.id;
    inboxChannel = sb.channel(`inbox:${uid}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${uid}` }, () => refreshUnread())
      .subscribe();
  }
}

// Shortcuts from Home's getting-started list.
async function startAction(kind, anchor = null) {
  if (kind === 'project') return createProject();
  if (kind === 'video') return newVideo();
  if (kind === 'invite') {
    const real = state.projects.filter((p) => !p.is_sample);
    if (!real.length) { toast('Invites are per project. Create one first.'); return createProject(); }
    // Inside a project, that project; elsewhere the most recent one. The box itself switches projects.
    const project = real.find((p) => p.id === currentProjectId()) || real[0];
    return showInvite(project.id, project.title);
  }
}

// The project list behind the sidebar and the New menu.
async function refreshNav() {
  if (!state.session) return;
  const { data } = await sb.from('projects').select(cols('id, title, image_url, is_sample, created_by, created_at, choreo_video_id, choreo_youtube')).order('created_at', { ascending: false });
  if (!data) return;
  state.projects = data;
  state.projectsFor = state.session?.user.id || null;
  if (state.profile) { paintNav(); paintNavDots(); }
}

// The sample project is always created and reset in English; user-entered content is preserved.
// A dot on a sidebar place someone saw while it was empty, once something has landed there.
// Opening the place clears it for good. Checked at most once a minute.
const NAV_DOTS = {
  queue: async () => (await unseenVideos()).length > 0,
  feedback: async () => Boolean((await noSample(sb.from('notes').select('id')).neq('author_id', state.session.user.id).limit(1)).data?.length),
  people: () => hasTeammates()
};
const dotsOn = new Set();
let dotsCheckedAt = 0;
async function paintNavDots() {
  const seen = state.profile?.onboarding?.seen || {};
  const here = (k) => location.pathname.startsWith(`/app/${k}`);
  const pending = Object.keys(NAV_DOTS).filter((k) => seen[`nav_watch_${k}`] && !seen[`nav_new_${k}`]);
  const clear = (k) => { dotsOn.delete(k); markSeen(`nav_new_${k}`); };
  for (const k of pending) if (dotsOn.has(k) && here(k)) clear(k);
  if (pending.length && Date.now() - dotsCheckedAt > 60e3) {
    dotsCheckedAt = Date.now();
    const found = await Promise.all(pending.map((k) => NAV_DOTS[k]().catch(() => false)));
    pending.forEach((k, i) => { if (found[i]) here(k) ? clear(k) : dotsOn.add(k); });
  }
  $$('.side-nav [data-nav]').forEach((a) => {
    const on = dotsOn.has(a.dataset.nav) || (a.dataset.nav === 'inbox' && dotsOn.has('queue'));
    a.classList.toggle('has-new', on);
    if (on && !a.querySelector('.nav-dot')) a.insertAdjacentHTML('beforeend', '<span class="nav-dot"><span class="sr-only">New</span></span>');
    if (!on) a.querySelector('.nav-dot')?.remove();
  });
}

async function openNew(event) {
  const anchor = event?.currentTarget instanceof Element ? event.currentTarget : null;
  const projectId = currentProjectId();
  const project = state.projects.find((p) => p.id === projectId);
  // Outside a project, the pickers offer real projects only.
  const real = state.projects.filter((p) => !p.is_sample);
  const actions = [
    { value: 'video', icon: 'upload', label: 'Upload video', hint: project ? `To ${project.title}` : 'A practice video or run-through' },
    { value: 'request', icon: 'assignment', label: 'New assignment', hint: project ? `A video for people in ${project.title} to send by a date` : 'Ask people to send a video by a date' },
    { value: 'event', icon: 'calendar', label: 'Add to calendar', hint: 'A rehearsal or a show' },
    ...(project && !project.is_sample ? [{ value: 'invite', icon: 'people', label: 'Invite people', hint: `To ${project.title}` }] : []),
    // Practice: the project's choreo video, from the same + button (its owner, while there's none yet).
    ...(project && !project.is_sample && schema.choreo && project.created_by === state.session?.user.id && !project.choreo_video_id && !project.choreo_youtube
      ? [{ value: 'choreo', icon: 'loop', label: 'Add a choreo video', hint: 'A YouTube link or a video file to practice from' }] : []),
    { value: 'project', icon: 'folder', label: 'New project', hint: 'A showcase, competition, or weekly practice' }
  ];
  const choice = await actionSheet({ title: 'Create', actions, anchor });
  if (choice === 'project') return createProject();
  if (choice === 'invite') return showInvite(project.id, project.title);
  if (choice === 'choreo') { if (await chooseChoreo({ projectId: project.id, anchor })) { await refreshNav(); navigate(`/app/p/${project.id}/practice?from=new`); } return; }
  if (choice === 'event') return editEvent({ projectId: project?.id || null });
  if (choice === 'request') {
    const target = project || (real.length === 1 ? real[0] : null);
    if (target) return newRequest(target.id);
    if (!real.length) { toast('Assignments belong to a project. Create one first.'); return createProject(); }
    const values = await dialog({ title: 'Assignment for which project?', fields: [{ name: 'project', label: 'Project', type: 'select', options: real.map((p) => ({ value: p.id, label: p.title })) }], confirm: 'Next' });
    if (values?.project) newRequest(values.project);
    return;
  }
  if (choice === 'video') newVideo(project);
}

async function newVideo(project = null) {
  if (project) return createVideo(project.id);
  const real = state.projects.filter((p) => !p.is_sample);
  if (!real.length) {
    toast('Videos live in a project. Create one first.');
    return createProject();
  }
  if (real.length === 1) return createVideo(real[0].id);
  const values = await dialog({ title: 'Upload to which project?', fields: [{ name: 'project', label: 'Project', type: 'select', options: real.map((p) => ({ value: p.id, label: p.title })) }], confirm: 'Next' });
  if (values?.project) createVideo(values.project);
}
$$('[data-new]').forEach((b) => b.addEventListener('click', openNew));
$$('[data-search]').forEach((b) => b.addEventListener('click', openSearch));
if (/Mac|iPhone|iPad/.test(navigator.platform)) $$('[data-kbd]').forEach((k) => { k.textContent = '⌘K'; });

// Wide screens can tuck the sidebar away; remembered per browser.
try { document.body.classList.toggle('side-hidden', localStorage.getItem('looproom:side') === 'hidden'); } catch {}
$$('[data-side-toggle]').forEach((b) => b.addEventListener('click', () => {
  // While it's peeking, the button in the sidebar keeps it open instead of hiding it.
  const hidden = document.body.classList.contains('side-peek') ? false : !document.body.classList.contains('side-hidden');
  document.body.classList.toggle('side-hidden', hidden);
  setPeek(false);
  try { localStorage.setItem('looproom:side', hidden ? 'hidden' : 'shown'); } catch {}
}));
// When it's tucked away, pointing at the open button (or the left edge) slides it out over the page
// until the pointer leaves it. Mouse only; a click still keeps it open.
const sideBar = $('[data-sidebar]');
const sideInner = $('.side-top [data-side-toggle]');
let peekTimer = 0;
function setPeek(on) {
  clearTimeout(peekTimer);
  if (on === document.body.classList.contains('side-peek')) return;
  document.body.classList.toggle('side-peek', on);
  const label = on ? 'Keep sidebar open' : 'Hide sidebar';
  sideInner.setAttribute('aria-label', label);
  sideInner.title = label;
}
function canPeek(event) {
  return event.pointerType === 'mouse' && document.body.classList.contains('side-hidden')
    && document.body.classList.contains('signed-in') && matchMedia('(min-width: 901px)').matches;
}
function peekSoon(event, delay) {
  if (!canPeek(event)) return;
  clearTimeout(peekTimer);
  peekTimer = setTimeout(() => setPeek(true), delay);
}
function unpeekSoon() {
  clearTimeout(peekTimer);
  if (document.body.classList.contains('side-peek')) peekTimer = setTimeout(() => setPeek(false), 300);
}
$('.topbar .side-open').addEventListener('pointerenter', (event) => peekSoon(event, 60));
$('.topbar .side-open').addEventListener('pointerleave', unpeekSoon);
sideBar.addEventListener('pointerenter', () => { if (document.body.classList.contains('side-peek')) clearTimeout(peekTimer); });
sideBar.addEventListener('pointerleave', unpeekSoon);
document.addEventListener('pointermove', (event) => {
  if (event.clientX <= 6 && !document.body.classList.contains('side-peek')) peekSoon(event, 120);
}, { passive: true });
sideBar.addEventListener('click', (event) => { if (event.target.closest('a[href]')) setPeek(false); });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') setPeek(false); });
$('[data-account-toggle]').addEventListener('click', () => $('[data-account-menu]').toggleAttribute('hidden'));
document.addEventListener('click', (event) => { if (!event.target.closest('[data-account]')) $('[data-account-menu]').hidden = true; });
$('[data-signout]').addEventListener('click', signOut);
async function signOut() {
  await sb.auth.signOut();
  if (inboxChannel) { sb.removeChannel(inboxChannel); inboxChannel = null; }
  state.session = null;
  state.profile = null;
  state.projects = [];
  navigate('/app/login');
}
$('[data-password]').addEventListener('click', () => { $('[data-account-menu]').hidden = true; navigate('/app/reset'); });
$('[data-rename]').addEventListener('click', renameMe);
async function renameMe() {
  $('[data-account-menu]').hidden = true;
  const values = await dialog({ title: 'Your name', fields: [{ name: 'name', label: 'Shown to people in your projects', value: state.profile.display_name, max: 60, required: true }] });
  if (!values?.name) return;
  const { error } = await sb.from('profiles').update({ display_name: values.name }).eq('id', state.session.user.id);
  if (error) return toast(friendlyError(error), 'error');
  state.profile.display_name = values.name;
  renderChrome();
  route();
}

// ---------- Sign in / sign up ----------
// The version of the Terms and Privacy Policy people agree to at sign-up (their effective date).
const TERMS_VERSION = '2026-10-25';
// Google's own "G" mark (their branding rules ask for it on sign-in buttons).
// Signing up (with email or Google) is the agreement: this line sits under every way in.
const legalLine = () => 'By continuing, you confirm you’re 14 or older and agree to the <a href="/terms" target="_blank" rel="noopener">Terms</a> and <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>.';
// Only ever send people back inside the app after signing in.
const safeNext = (next) => (next && /^\/app(\/|$|\?)/.test(next) && !next.startsWith('//') ? next : '/app');

function renderLogin() {
  const params = new URLSearchParams(location.search);
  const next = safeNext(params.get('next'));
  const joining = next.startsWith('/app/join/'); // arrived from an invite link
  const sending = next.startsWith('/app/s/'); // wrote a note on a shared video and pressed Send
  if (state.session && state.recovering) return navigate('/app/reset', { replace: true });
  if (state.session && state.profile) return navigate(next, { replace: true });
  if (state.session) return renderName();
  let mode = params.get('mode') === 'signup' ? 'signup' : 'login';
  // Shown once: an error that came back from an email link or Google (captured at startup).
  let notice = state.authError ? friendlyError({ message: state.authError }) : null;
  state.authError = null;
  // Right after an account is deleted (the sign-out can draw this screen more than once, so it's time-based).
  const farewell = (state.farewellUntil || 0) > Date.now();
  renderChrome();
  const paint = (email = params.get('email') || '') => {
    const signup = mode === 'signup';
    view.innerHTML = `<section class="auth">
      <div class="auth-card">
        <a class="auth-brand" href="/" aria-label="dancerly home"><img class="brand-logo" src="/logo-wordmark.png" alt="dancerly" width="542" height="128" /></a>
        <div class="seg" role="tablist"><button role="tab" type="button" data-mode="signup" aria-selected="${signup}">Sign up</button><button role="tab" type="button" data-mode="login" aria-selected="${!signup}">Log in</button></div>
        <h1>${sending ? (signup ? 'Sign up to send your note' : 'Log in to send your note') : joining ? (signup ? 'Join the project on dancerly' : 'Log in to join the project') : signup ? 'Create your free account' : 'Welcome back'}</h1>
        <p class="muted">${sending ? 'Your note is saved. It goes to the project as soon as you log in.' : joining ? (signup ? 'Create your account and you’re in. We’ll confirm your email once.' : 'You’ll go straight into the project.') : signup ? 'Free for you and your whole team. No credit card. We’ll confirm your email once.' : (GOOGLE_ENABLED ? 'Pick up where you left off.' : 'Log in with your email and password.')}</p>
        ${farewell ? '<p class="form-note" role="status">Your account has been deleted. Thanks for rehearsing with us.</p>' : ''}
        ${notice ? `<p class="form-error" role="alert">${esc(notice)}</p>` : ''}
        ${GOOGLE_ENABLED ? `<button type="button" class="btn google" data-google>${GOOGLE_G} Continue with Google</button><div class="or"><span>or with email</span></div>` : ''}
        <form data-auth-form>
          ${signup ? '<label class="field"><span>Your name</span><input name="name" autocomplete="name" maxlength="60" required placeholder="Maya Chen" /></label>' : ''}
          <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required placeholder="you@example.com" value="${esc(email)}" /></label>
          <label class="field"><span>Password${signup ? ' <small>8+ characters</small>' : ''}</span>
            <span class="password"><input name="password" type="password" autocomplete="${signup ? 'new-password' : 'current-password'}" minlength="${signup ? 8 : 1}" required /><button type="button" class="reveal" data-reveal aria-label="Show password">Show</button></span>
          </label>
          ${signup ? '' : '<button type="button" class="link-btn" data-forgot>Forgot password?</button>'}
          <button class="btn primary wide" type="submit">${signup ? 'Create account' : 'Log in'}</button>
          <p class="form-error" data-form-error role="alert" hidden></p>
        </form>
        <p class="fine auth-legal">${legalLine()}</p>
      </div>
    </section>`;
    const form = $('[data-auth-form]');
    $$('[data-mode]').forEach((b) => b.addEventListener('click', () => { mode = b.dataset.mode; notice = null; paint(form.email.value.trim()); }));
    $('[data-reveal]').addEventListener('click', (event) => togglePassword(form.password, event.currentTarget));
    $('[data-forgot]')?.addEventListener('click', () => renderForgot(form.email.value.trim()));
    $('[data-google]')?.addEventListener('click', async () => {
      const { error } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}${next}`, queryParams: { prompt: 'select_account' } } });
      if (error) showError(friendlyError(error));
    });
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const email = form.email.value.trim();
      const password = form.password.value;
      const name = form.elements.namedItem('name')?.value.trim(); // form.name is the form's own name attribute, not the field
      const button = form.querySelector('button[type="submit"]');
      const label = button.textContent;
      button.disabled = true;
      button.textContent = signup ? 'Creating…' : 'Logging in…';
      const done = (message) => { button.disabled = false; button.textContent = label; showError(message); };
      if (signup) {
        const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}${next}`, data: { display_name: name, ...signupSource(), terms_version: TERMS_VERSION, terms_accepted_at: new Date().toISOString(), age_confirmed: '14+' } } });
        if (error) return done(friendlyError(error));
        // Supabase answers an already-registered email with an empty user instead of an error.
        if (data.user && !data.user.identities?.length) return done('That email already has an account. Log in instead — or use “Forgot password?” if you never set one.');
        if (!data.session) renderCheckInbox(email, next, 'signup');
        return; // With a session, onAuthStateChange takes over.
      }
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (!error) return;
      if (/not confirmed/i.test(error.message)) {
        await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: `${location.origin}${next}` } });
        return renderCheckInbox(email, next, 'signup');
      }
      done(friendlyError(error));
    });
  };
  const showError = (message) => { const el = $('[data-form-error]'); el.textContent = message; el.hidden = false; };
  paint();
}

function togglePassword(input, button) {
  const show = input.type === 'password';
  input.type = show ? 'text' : 'password';
  button.textContent = show ? 'Hide' : 'Show';
  button.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
}

function renderForgot(email = '') {
  renderChrome();
  view.innerHTML = `<section class="auth"><form class="auth-card" data-forgot-form>
    <h1>Reset your password</h1>
    <p class="muted">We’ll email you a code to set a new one. Also works if you joined before dancerly had passwords.</p>
    <label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required value="${esc(email)}" placeholder="you@example.com" /></label>
    <button class="btn primary wide" type="submit">Email me a code</button>
    <p class="form-error" data-form-error role="alert" hidden></p>
    <button type="button" class="btn ghost wide" data-back-login>Back to log in</button>
  </form></section>`;
  const form = $('[data-forgot-form]');
  form.email.focus();
  $('[data-back-login]').addEventListener('click', () => renderLogin());
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = 'Sending…';
    const value = form.email.value.trim();
    const { error } = await sb.auth.resetPasswordForEmail(value, { redirectTo: `${location.origin}/app/reset` });
    if (error) {
      button.disabled = false;
      button.textContent = 'Email me a code';
      const el = $('[data-form-error]');
      el.textContent = friendlyError(error);
      el.hidden = false;
      return;
    }
    renderCheckInbox(value, '/app/reset', 'recovery');
  });
}

// One email per account lifetime (confirming sign-up), plus password resets.
function renderCheckInbox(email, next, purpose) {
  const recovery = purpose === 'recovery';
  view.innerHTML = `<section class="auth"><div class="auth-card center">
    <div class="inbox-icon">${ic('mail', 'solo')}</div>
    <h1>${recovery ? 'Check your inbox' : 'Confirm your email'}</h1>
    <p class="muted">We sent an email to <b>${esc(email)}</b>. Type the code here — or open the link on this device.${recovery ? '' : ' You only do this once; after that, log in with your password.'}</p>
    <form class="code-form" data-code-form>
      <label class="sr-only" for="otp">Code from the email</label>
      <input id="otp" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6,8}" maxlength="8" placeholder="123456" required />
      <button class="btn primary" type="submit">${recovery ? 'Continue' : 'Confirm'}</button>
    </form>
    <p class="form-error" data-code-error role="alert" hidden></p>
    <p class="fine">Codes and links work once and expire after an hour. Opening the link in your mail app confirms it there, not here.</p>
    <button class="btn wide" data-resend disabled>Resend in <span data-count>60</span>s</button>
    <button class="btn ghost wide" data-other>Use a different email</button>
  </div></section>`;
  let left = 60;
  const timer = setInterval(() => {
    left -= 1;
    const b = $('[data-resend]');
    if (!b) return clearInterval(timer);
    if (left <= 0) { clearInterval(timer); b.disabled = false; b.textContent = 'Resend the email'; } else $('[data-count]').textContent = left;
  }, 1000);
  $('[data-resend]').addEventListener('click', async () => {
    const { error } = recovery
      ? await sb.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/app/reset` })
      : await sb.auth.resend({ type: 'signup', email, options: { emailRedirectTo: `${location.origin}${next}` } });
    toast(error ? friendlyError(error) : 'Sent again. Check spam if it’s not there.', error ? 'error' : 'info');
  });
  $('[data-other]').addEventListener('click', () => { clearInterval(timer); recovery ? renderForgot() : renderLogin(); });
  $('#otp').focus();
  $('[data-code-form]').addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = event.currentTarget.querySelector('button');
    const label = button.textContent;
    button.disabled = true;
    button.textContent = 'Checking…';
    if (recovery) state.recovering = true;
    // Verifying here (not in the mail app's browser) is what signs you in on this device.
    const { error } = await sb.auth.verifyOtp({ email, token: event.currentTarget.code.value.trim(), type: recovery ? 'recovery' : 'signup' });
    if (error) {
      state.recovering = false;
      button.disabled = false;
      button.textContent = label;
      const el = $('[data-code-error]');
      el.textContent = friendlyError(error);
      el.hidden = false;
      return;
    }
    clearInterval(timer);
    if (recovery) navigate('/app/reset', { replace: true });
  });
  return () => clearInterval(timer);
}

function renderReset() {
  renderChrome();
  if (!state.session) {
    view.innerHTML = `<section class="auth"><div class="auth-card center">
      <h1>This reset link has expired</h1>
      <p class="muted">Each link and code works once. Ask for a new one.</p>
      <button class="btn primary wide" data-new>Send a new code</button>
    </div></section>`;
    $('[data-new]').addEventListener('click', () => renderForgot());
    return;
  }
  if (!state.recovering) setCrumbs([['Me', '/app/me'], ['Password']]);
  view.innerHTML = `<section class="auth"><form class="auth-card" data-reset-form>
    <h1>${state.recovering ? 'Set a new password' : 'Change password'}</h1>
    <p class="muted">For <b>${esc(state.session.user.email || '')}</b>. You’ll use it to log in from now on.</p>
    <label class="field"><span>New password <small>8+ characters</small></span>
      <span class="password"><input name="password" type="password" autocomplete="new-password" minlength="8" required /><button type="button" class="reveal" data-reveal aria-label="Show password">Show</button></span>
    </label>
    <button class="btn primary wide" type="submit">Save password</button>
    <p class="form-error" data-form-error role="alert" hidden></p>
  </form></section>`;
  const form = $('[data-reset-form]');
  form.password.focus();
  $('[data-reveal]').addEventListener('click', (event) => togglePassword(form.password, event.currentTarget));
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    button.textContent = 'Saving…';
    const { error } = await sb.auth.updateUser({ password: form.password.value });
    if (error) {
      button.disabled = false;
      button.textContent = 'Save password';
      const el = $('[data-form-error]');
      el.textContent = friendlyError(error);
      el.hidden = false;
      return;
    }
    state.recovering = false;
    toast('Password saved. Use it next time you log in.');
    navigate('/app', { replace: true });
  });
}

// Signed up with Google: their Google profile photo becomes their dancerly photo, copied into dancerly's own storage
// (a Google link can change or stop working). Only when the profile is first made, never over a photo they chose;
// if the copy fails they keep their initials, and they can change or remove it in Settings any time.
async function googlePhoto() {
  const user = state.session?.user;
  const meta = user?.user_metadata || {};
  const google = user?.app_metadata?.provider === 'google' || (user?.identities || []).some((i) => i.provider === 'google');
  const src = meta.avatar_url || meta.picture;
  if (!google || !src || !/^https:\/\/[^/]+\.googleusercontent\.com\//.test(src) || state.profile?.avatar_url) return;
  try {
    const res = await fetch(src.replace(/=s\d+(-c)?$/, '=s512-c'), { mode: 'cors', credentials: 'omit', referrerPolicy: 'no-referrer' });
    if (!res.ok) return;
    const blob = await res.blob();
    const file = new File([blob], 'google-photo.jpg', { type: blob.type || 'image/jpeg' });
    const url = await uploadImage(file, `users/${user.id}`);
    const { error } = await sb.from('profiles').update({ avatar_url: url }).eq('id', user.id).is('avatar_url', null);
    if (error || !state.profile || state.profile.id !== user.id) return;
    state.profile.avatar_url = url;
    rememberPhotos([state.profile]);
    paintNav();
  } catch { /* keeps the initials */ }
}

// First visit after signing in: everyone needs a name teammates will recognise.
function renderName() {
  renderChrome();
  const meta = state.session.user.user_metadata || {};
  const suggested = meta.full_name || meta.name || '';
  const unsigned = !meta.terms_version; // signed up with Google, not the email form
  view.innerHTML = `<section class="auth"><form class="auth-card" data-name-form>
    <h1>What should people call you?</h1>
    <p class="muted">This name appears on your notes and in @mentions.</p>
    <label class="field"><span>Your name</span><input name="name" maxlength="60" required value="${esc(suggested)}" placeholder="Maya Chen" /></label>
    <button class="btn primary wide" type="submit">Continue</button>
    ${unsigned ? `<p class="fine auth-legal">${legalLine()}</p>` : ''}
  </form></section>`;
  $('[data-name-form] input').focus();
  $('[data-name-form]').addEventListener('submit', async (event) => {
    event.preventDefault();
    const name = event.currentTarget.name.value.trim();
    if (!name) return;
    const { data, error } = await sb.from('profiles').insert({ id: state.session.user.id, display_name: name }).select().single();
    if (error) return toast(friendlyError(error), 'error');
    state.profile = data;
    googlePhoto(); // in the background: the next screens don't wait for it
    if (unsigned) sb.auth.updateUser({ data: { ...signupSource(), terms_version: TERMS_VERSION, terms_accepted_at: new Date().toISOString(), age_confirmed: '14+' } });
    route();
  });
}

// Phones: the Me tab is the hub for everything the sidebar holds beyond the tabs.
function renderMe() {
  setCrumbs([['Me']]);
  const user = state.session.user;
  const row = (href, label, extra = '') => `<a href="${href}" data-link><span>${label}</span>${extra}<i>›</i></a>`;
  view.innerHTML = `<section class="page narrow">
    <div class="me-card">
      ${avatar(state.profile.display_name, state.session.user.id, 'xl')}
      <div><h1>${esc(state.profile.display_name)}</h1><p class="muted">${esc(user.email || '')}</p></div>
    </div>
    <div class="list-group">
      ${row('/app/inbox', 'Inbox', '<span class="badge" data-unread hidden></span>')}
      ${row('/app/calendar', 'Calendar')}
      ${row('/app/me/recaps', 'My recaps')}
      ${row(`/app/people/${user.id}`, 'My activity')}
    </div>
    <div class="list-group">
      ${row('/app/people', 'People')}
    </div>
    <div class="list-group">
      ${row('/app/settings/account', 'Account')}
      ${row('/app/settings/notifications', 'Notifications')}
      ${row('/app/settings/plan', 'Plan', '<small>Free</small>')}
      ${row('/app/trash', 'Trash')}
    </div>
    <div class="list-group">
      <button type="button" data-install-app hidden><span>Install app</span><i>›</i></button>
      <a href="#help" data-help><span>Help &amp; support</span><i>›</i></a>
    </div>
    <div class="list-group">
      <button data-me-signout class="danger-text"><span>Log out</span></button>
    </div>
    <p class="me-delete"><a href="/app/account/delete" data-link>Delete account</a></p>
  </section>`;
  $('[data-me-signout]').addEventListener('click', signOut);
  paintEntries();
  refreshUnread();
}

// ---------- Joining with an invite link ----------
async function renderJoin(code) {
  renderChrome();
  const { data, error } = await sb.rpc('invite_preview', { p_code: code });
  if (error) throw error;
  const invite = data?.[0];
  if (!invite || !invite.valid) {
    view.innerHTML = `<section class="auth"><div class="auth-card center"><div class="inbox-icon">${ic('clock', 'solo')}</div><h1>This invite has expired</h1><p class="muted">Ask the project owner for a new link.</p><a class="btn wide" href="/app" data-link>Go to dancerly</a></div></section>`;
    return;
  }
  const signedIn = Boolean(state.session);
  // Coming back from signing up or in for this invite: join straight away instead of asking again.
  const auto = new URLSearchParams(location.search).get('auto') === '1';
  // What the link was shared for (a team recap posted in the group chat): opened right after joining.
  const thenParam = new URLSearchParams(location.search).get('then') || '';
  const then = /^\/app\/recaps\/[0-9a-f-]{36}$/.test(thenParam) ? thenParam : '';
  const back = `/app/join/${code}?auto=1${then ? `&then=${encodeURIComponent(then)}` : ''}`;
  const join = async () => {
    if (!state.profile) return renderName();
    const { data: projectId, error: joinErr } = await sb.rpc('accept_invite', { p_code: code });
    if (joinErr) return toast(friendlyError(joinErr), 'error');
    if (then) return navigate(then, { replace: true });
    // The project page greets them with what to do first.
    state.justJoined = projectId;
    navigate(`/app/p/${projectId}`, { replace: true });
  };
  // Already on the team (they can open it): straight to what was shared, no invite screen.
  if (signedIn && then) {
    const { data: seen } = await sb.from('recaps').select('id').eq('id', then.split('/').pop()).maybeSingle();
    if (seen) return navigate(then, { replace: true });
  }
  if (signedIn && auto) {
    view.innerHTML = `<section class="auth"><div class="auth-card center">${projectMark({ title: invite.project_title }, 'big')}<h1>Joining ${esc(invite.project_title)}…</h1></div></section>`;
    return join();
  }
  // From an email invite (send-invite): the address it went to, so sign-up starts with it filled in.
  const sentTo = new URLSearchParams(location.search).get('email');
  const invitedEmail = sentTo && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(sentTo) ? `&email=${encodeURIComponent(sentTo)}` : '';
  view.innerHTML = `<section class="auth"><div class="auth-card center">
    ${projectMark({ title: invite.project_title }, 'big')}
    <p class="eyebrow">You’re invited to</p><h1>${esc(invite.project_title)}</h1>
    <p class="muted">${invite.member_count} ${Number(invite.member_count) === 1 ? 'person is' : 'people are'} already here, giving each other feedback on practice videos.</p>
    <ul class="join-next"><li>${ic('play', 'solo')}Watch the team’s latest takes</li><li>${ic('reply', 'solo')}See notes left for you, on the exact count</li><li>${ic('upload', 'solo')}Send your own take when you practice</li></ul>
    ${signedIn
      ? '<button class="btn primary wide" data-accept>Join project</button>'
      : `${GOOGLE_ENABLED ? `<button type="button" class="btn google wide" data-join-google>${GOOGLE_G} Continue with Google</button>` : ''}
        <a class="btn ${GOOGLE_ENABLED ? '' : 'primary '}wide" href="/app/login?mode=signup&next=${encodeURIComponent(back)}${invitedEmail}" data-link>Sign up with email</a>
        <a class="btn ghost wide" href="/app/login?next=${encodeURIComponent(back)}${invitedEmail}" data-link>I already have an account</a>
        <p class="fine auth-legal">${legalLine()}</p>`}
  </div></section>`;
  $('[data-accept]')?.addEventListener('click', join);
  $('[data-join-google]')?.addEventListener('click', async () => {
    const { error: gErr } = await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}${back}`, queryParams: { prompt: 'select_account' } } });
    if (gErr) toast(friendlyError(gErr), 'error');
  });
}

// ---------- Session ----------
async function loadProfile() {
  if (!state.session) { state.profile = null; return; }
  const user = state.session.user;
  let { data, error } = await sb.from('profiles').select(cols('id, display_name, avatar_url, onboarding')).eq('id', user.id).maybeSingle();
  // At start-up this runs alongside the schema check: a column it doesn't have yet means asking again once that's in.
  if (error && /42703|does not exist/i.test(`${error.code} ${error.message}`) && schemaReady) {
    await schemaReady;
    ({ data } = await sb.from('profiles').select(cols('id, display_name, avatar_url, onboarding')).eq('id', user.id).maybeSingle());
  }
  // A name typed at sign-up travels in the magic link; save it the first time we see this person.
  const pending = user.user_metadata?.display_name;
  if (!data && pending) ({ data } = await sb.from('profiles').insert({ id: user.id, display_name: String(pending).slice(0, 60) }).select().single());
  state.profile = data || null;
  if (data) rememberPhotos([data]);
  if (data) saveTimezone(user.id);
}

// Email follow-ups keep quiet hours in each person's own time zone
// (migration 048). Each is saved once per browser and account, and again when it changes.
function saveTimezone(userId) {
  const save = (key, value, row) => {
    try { if (!value || localStorage.getItem(key) === value) return; } catch { return; }
    sb.from('notification_settings').upsert({ user_id: userId, ...row }, { onConflict: 'user_id' })
      .then(({ error }) => { if (!error) try { localStorage.setItem(key, value); } catch {} });
  };
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  save(`looproom:tz:${userId}`, tz, { timezone: tz });
}

// What the ⌘K palette can do besides searching.
ctx.commands = [
  { label: 'Upload video', hint: 'New video or take', run: () => newVideo(state.projects.find((p) => p.id === currentProjectId()) || null) },
  { label: 'New assignment', hint: 'Ask people to send a video by a date', run: () => (currentProjectId() ? newRequest(currentProjectId()) : openNew()) },
  { label: 'New recap', hint: 'Summary by AI', run: () => newRecap({ projectId: currentProjectId() }) },
  { label: 'Add to calendar', hint: 'Rehearsal or show', run: () => editEvent({ projectId: currentProjectId() }) },
  { label: 'New project', run: () => createProject() },
  { label: 'Go to Inbox', run: () => navigate('/app/inbox') },
  { label: 'Go to videos to review', run: () => navigate('/app/queue') },
  { label: 'Go to Feedback', run: () => navigate('/app/feedback') },
  { label: 'Go to Calendar', run: () => navigate('/app/calendar') },
  { label: 'Go to Settings', run: () => navigate('/app/settings') },
  { label: 'Send feedback', hint: 'A bug, an idea, or a question', run: () => openHelp({ kind: 'idea' }) },
  { label: 'Get help', hint: 'Email us or read the FAQ', run: () => openHelp({ kind: 'question' }) }
];

Object.assign(ctx, { state, view, navigate, setCrumbs, refreshNav, refreshUnread, startAction, route, signOut, sampleBar: paintSampleBar });

rememberSource(); // credit a later signup to the link that brought them here
startMonitoring();
keepBrandName(); // so a browser translator doesn't turn the name into "dance-like"

let booted = false;
let schemaReady = null; // the start-up schema check, while it runs
sb.auth.onAuthStateChange((event, session) => {
  // Supabase callbacks must stay synchronous; do the follow-up work on the next tick.
  // A password-reset link signs you in just long enough to choose a new password.
  if (event === 'PASSWORD_RECOVERY') state.recovering = true;
  const changed = (session?.user.id || null) !== (state.session?.user.id || null);
  state.session = session;
  setMonitoredUser(session?.user.id);
  if (booted && changed && (event === 'SIGNED_IN' || event === 'SIGNED_OUT')) setTimeout(async () => { await loadProfile(); route(); }, 0);
});

(async () => {
  const { data } = await sb.auth.getSession();
  state.session = data.session;
  setMonitoredUser(data.session?.user.id);
  // The schema check and the profile go out together: the profile doesn't wait on the check.
  schemaReady = detectSchema();
  await Promise.all([schemaReady, loadProfile()]);
  // A failed magic link or Google sign-in lands here with the reason in the URL; keep it for the login page.
  const hashParams = new URLSearchParams(location.hash.slice(1));
  const search = new URLSearchParams(location.search);
  state.authError = hashParams.get('error_description') || search.get('error_description');
  if (hashParams.get('type') === 'recovery') state.recovering = true;
  // Tidy the URL after a magic-link or Google redirect.
  if (location.hash.includes('access_token') || state.authError || search.has('code')) history.replaceState({}, '', location.pathname + (search.get('auto') === '1' ? '?auto=1' : ''));
  if (state.session && state.profile && location.pathname.startsWith('/app/login')) {
    history.replaceState({}, '', safeNext(new URLSearchParams(location.search).get('next')));
  }
  booted = true;
  route();
})();

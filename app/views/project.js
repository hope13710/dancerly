// Projects: the list, and each project's tabs — Videos, Notes, People, Settings.
import { uploadTake, checkTakeFile } from '../upload.js';
import { thumbUrls, backfillThumbs } from '../thumbs.js';
import { cols, schema, fmtFine, notChoreo, canShareLinks, Unavailable, isMissingRow } from '../client.js';
import { sb, $, $$, esc, timeAgo, toast, friendlyError, dialog, actionSheet, withUploadBar, wasCanceled, loadMembers, avatar, projectMark, wireImagePicker, TAKE_BUCKET, isPublicMedia } from '../client.js';
import { ctx } from '../ctx.js';
import { formationsRow, loadPlan, canEditFormations } from './formations.js';
import { NOTE_SELECT, noteRow, tabs, empty, namesFor, projectGoal, upcomingEvents, daysUntil, daysLabel, nameMatches } from './shared.js';
import { loadGroups, groupsSection, wireGroups } from './groups.js';
import { memberWelcome, sampleOffer, samplePeek, track, seen, markSeen, onboarding } from '../onboarding.js';
import { ic } from '../icons.js';
import { loadChoreo, chooseChoreo, choreoMenu, choreoCard, choreoTitle, canChoreo } from './practice.js';

// Under every file picker: what makes a rehearsal video easy to give feedback on.
const FILE_HINT = 'Tip: film from the front, whole body in frame, with the music, start to finish · MP4, MOV, or WebM';

const plural = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`;
// Rename a video (its creator or the project owner, as the database allows). Returns the new title, or null.
export async function renameVideo(video) {
  const got = await dialog({ title: 'Rename video', fields: [{ name: 'title', label: 'Name', value: video.title, required: true, max: 120 }], confirm: 'Save' });
  if (!got || !got.title || got.title === video.title) return null;
  const { error } = await sb.from('videos').update({ title: got.title }).eq('id', video.id);
  if (error) { toast(friendlyError(error), 'error'); return null; }
  toast('Video renamed.');
  return got.title;
}

export async function renderProjects() {
  const { view, setCrumbs } = ctx;
  setCrumbs([['Projects']]);
  const { data: projects, error } = await sb.from('projects')
    .select(cols('id, title, image_url, is_sample, created_at, project_members(count), videos(count)'))
    .order('created_at', { ascending: false });
  if (error) throw error;
  // Your projects, then the sample on its own row so it never reads as one of them.
  const card = (p) => `<a class="card project-card" href="/app/p/${p.id}" data-link>
        ${projectMark(p)}
        ${p.is_sample ? '<span class="tag sample-tag card-eyebrow">Sample</span>' : ''}
        <h3>${esc(p.title)}</h3>
        <p class="muted">${plural(p.videos[0]?.count ?? 0, 'video')} · ${plural(p.project_members[0]?.count ?? 1, 'member')}</p>
      </a>`;
  const real = projects.filter((p) => !p.is_sample);
  const sample = projects.find((p) => p.is_sample);
  view.innerHTML = `<section class="page">
    <header class="page-head"><div><h1>Projects</h1><p class="muted sub">One project per goal — a showcase, a competition, or weekly practice.</p></div><button class="btn primary" data-new-project>+ New project</button></header>
    ${projects.length ? `${real.length ? `<div class="cards">${real.map(card).join('')}</div>` : ''}
      ${sample ? `<h2 class="section-label">Try it out</h2><div class="cards">${card(sample)}</div>`
        : schema.firstRun ? '<div class="muted projects-sample"><span>Want to try things without touching real work?</span><button type="button" class="link-btn" data-open-sample="projects">Open the sample project</button></div>' : ''}`
    : empty('folder', 'Create your first project', 'A project is your rehearsal space for one piece: a showcase, a competition, a class, or your own practice. Bring in rehearsal videos, plan formations, and leave notes on the count.', `<button class="btn primary" data-new-project>+ New project</button>${schema.firstRun ? '<button class="btn" data-open-sample>Explore a sample first</button>' : ''}`)}
  </section>`;
  $$('[data-new-project]').forEach((b) => b.addEventListener('click', createProject));
}

export async function createProject() {
  const values = await dialog({ title: 'New project', fields: [{ name: 'title', label: 'Project name', placeholder: 'Showcase 2026', required: true }], confirm: 'Create project' });
  if (!values?.title) return;
  const { data, error } = await sb.from('projects').insert({ title: values.title }).select('id').single();
  if (error) return toast(friendlyError(error), 'error');
  ctx.navigate(`/app/p/${data.id}`);
}

// Files go right away when they're yours to remove; anything else is cleared by the hourly storage cleanup.
export function removeTakeFiles(list) {
  const paths = list.flatMap((t) => [t.storage_path, t.thumb_path]).filter((p) => p && !isPublicMedia(p));
  if (paths.length) sb.storage.from(TAKE_BUCKET).remove(paths).then(() => {}, () => {});
}

// Deleting a video (from its page or the list). With the trash (migration 032) it moves there at once, with
// Undo on the toast, the way Drive and Notion do it; before that, it asks first and deletes for good.
// afterUndo runs once a trashed video is back. True if it went.
export async function confirmDeleteVideo({ projectId, projectTitle, video, takes, afterUndo = () => ctx.route() }) {
  if (schema.trash) {
    const { error } = await sb.rpc('trash_item', { p_kind: 'video', p_id: video.id });
    if (error) { toast(friendlyError(error), 'error'); return false; }
    track('video_deleted', { takes: takes.length, trash: true });
    toast('Moved to Trash. You can restore it for 30 days.', 'info', { label: 'Undo', run: () => restoreFromTrash('video', video.id, afterUndo) });
    return true;
  }
  const { count } = await sb.from('notes').select('id', { count: 'exact', head: true }).eq('video_id', video.id);
  const parts = [takes.length > 1 ? `all ${takes.length} takes` : null, count ? `${count} ${count === 1 ? 'note' : 'notes'}` : null].filter(Boolean);
  const sure = await dialog({
    title: `Delete “${video.title}”?`,
    body: `${parts.length ? `This deletes ${parts.join(' and ')} ` : 'This deletes the video '}for everyone in ${esc(projectTitle)}. This can’t be undone.`,
    confirm: 'Delete video',
    danger: true
  });
  if (!sure) return false;
  const { error } = await sb.from('videos').delete().eq('id', video.id).eq('project_id', projectId);
  if (error) { toast(friendlyError(error), 'error'); return false; }
  removeTakeFiles(takes);
  track('video_deleted', { takes: takes.length });
  toast('Video deleted.');
  return true;
}

// Undo on the toast, or Restore in Trash. Returns the video to open, or null.
export async function restoreFromTrash(kind, id, after = () => {}) {
  const { data: videoId, error } = await sb.rpc('restore_item', { p_kind: kind, p_id: id });
  if (error) { toast(friendlyError(error), 'error'); return null; }
  track('trash_restored', { kind });
  toast(kind === 'project' ? 'Project restored.' : kind === 'video' ? 'Video restored.' : 'Take restored.');
  after(videoId);
  return videoId;
}

// Shared header + tabs for every project screen.
// withChoreo: also load the choreo video (p.choreo, a promise) as soon as the project row is in, rather than after
// the members' names.
export async function loadProject(projectId, { withChoreo = false } = {}) {
  const projectQ = Promise.resolve(sb.from('projects').select(cols('id, title, image_url, is_sample, created_at, created_by, target_event_id, allow_share_cards, auto_recap, choreo_video_id, choreo_youtube, choreo_title, choreo_bpm, choreo_count_start, members_share_practice, members_share_links, members_edit_formations')).eq('id', projectId).single());
  const choreoQ = withChoreo ? projectQ.then(({ data }) => (data ? loadChoreo(data) : null)) : null;
  choreoQ?.catch(() => {});
  // The goal (the next show) only needs the project's id, so it loads alongside rather than after.
  const [{ data: project, error }, members, upcoming] = await Promise.all([
    projectQ,
    loadMembers(projectId),
    upcomingEvents(projectId)
  ]);
  if (isMissingRow(error)) throw new Unavailable('This project isn’t available', 'It may have been deleted or moved to the Trash, or you’re no longer in it.', ['/app/projects', 'Go to Projects']);
  if (error) throw error;
  const goal = projectGoal(project, upcoming);
  const me = ctx.state.session.user.id;
  const isOwner = members.some((m) => m.user_id === me && m.role === 'owner');
  return { project, members, isOwner, me, goal, choreo: choreoQ };
}

// Four tabs people use every week; the rest one tap away under More, and Settings as a gear (Hick's law:
// nine equal tabs made every visit a choice, and on phones most of them were off screen).
const MAIN_TABS = [['videos', 'Videos', ''], ['notes', 'Notes', '/notes'], ['requests', 'Assignments', '/requests'], ['people', 'People', '/people'], ['overview', 'Overview', '/overview']];
const PHONE_MORE = ['people', 'overview'];
const MORE_TABS = [['calendar', 'Calendar', '/calendar'], ['recaps', 'Recaps', '/recaps'], ['pages', 'Pages', '/pages']];
function projectTabs(base, current) {
  // On phones People and Overview also go under More, so the whole row (More and Settings included) fits on
  // a 390px screen without scrolling; whichever tab is open stays in the row.
  const link = ([key, label, path], cls = '') => `<a href="${base}${path}" data-link ${cls ? `class="${cls}"` : ''} ${key === current ? 'aria-current="page"' : ''}>${esc(label)}</a>`;
  const inMore = MORE_TABS.find(([key]) => key === current);
  const item = ([key, label, path], cls = '') => `<a role="menuitem" href="${base}${path}" data-link ${cls ? `class="${cls}"` : ''}>${esc(label)}</a>`;
  const phoneMore = MAIN_TABS.filter(([key]) => PHONE_MORE.includes(key) && key !== current);
  return `<nav class="tabs project-tabs" aria-label="Views">${MAIN_TABS.map((t) => link(t, PHONE_MORE.includes(t[0]) && t[0] !== current ? 'tab-wide' : '')).join('')}${inMore ? link(inMore) : ''}
    <details class="tabs-more"><summary>More${ic('down', 'after')}</summary><div class="tabs-more-menu" role="menu">${phoneMore.map((t) => item(t, 'tab-narrow')).join('')}${MORE_TABS.filter(([key]) => key !== current).map((t) => item(t)).join('')}</div></details>
    <a class="tabs-gear" href="${base}/settings" data-link aria-label="Settings" title="Settings" ${current === 'settings' ? 'aria-current="page"' : ''}>${ic('settings', 'solo')}<span class="wide-only"> Settings</span></a></nav>`;
}
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => { document.querySelectorAll('details.tabs-more[open], details.menu-more[open]').forEach((d) => { if (!d.contains(e.target)) d.removeAttribute('open'); }); });
}

export function projectHead({ project, members, goal }, tab, actions = '') {
  const base = `/app/p/${project.id}`;
  // What the team is working toward, on every tab: "🎯 Spring Showcase · 12 days".
  const goalChip = goal ? `<a class="goal-chip" href="${base}/overview" data-link title="${goal.picked ? 'Project goal' : 'Next show'}">${ic('flag')}<span class="goal-name">${esc(goal.title)}</span><b>${daysLabel(daysUntil(goal.starts_at))}</b></a>` : '';
  return `<header class="page-head project-head">
      <div class="project-title">${projectMark(project, 'head')}<div>${project.is_sample ? '<p class="eyebrow">Sample project</p>' : ''}<h1>${esc(project.title)}</h1>
        <a class="members" href="${base}/people" data-link>${members.slice(0, 6).map((m) => `${avatar(m.name, m.user_id)}`).join('')}${members.length > 6 ? `<span class="avatar more">+${members.length - 6}</span>` : ''}<span class="link">${members.length} ${members.length === 1 ? 'member' : 'members'}</span></a>
        ${goalChip}
      </div></div>
      <div class="head-actions">${project.is_sample ? `${actions.replace(/data-invite\b/g, 'data-sample-invite')}<button type="button" class="btn icon" data-sample-more aria-label="More for the sample" title="More">${ic('more', 'solo')}</button>` : actions}</div>
    </header>
    ${projectTabs(base, tab)}`;
}

export async function renderProject(projectId) {
  const { view, setCrumbs } = ctx;
  const planQ = loadPlan(projectId);
  planQ.catch(() => {});
  const [p, { data: videos, error: vErr }] = await Promise.all([
    loadProject(projectId, { withChoreo: true }),
    notChoreo(sb.from('videos').select('id, title, created_at, created_by, takes(id, number, created_at, storage_path, thumb_path, project_id, video_id), notes(status)')).eq('project_id', projectId).order('created_at', { ascending: false })
  ]);
  if (vErr) throw vErr;
  const [choreo, formationPlan] = await Promise.all([p.choreo, planQ]);
  setCrumbs([['Projects', '/app/projects'], [p.project.title]]);
  // The sample is its creator's sandbox: they can always clear it out, even after handing ownership away.
  const sampleMine = p.project.is_sample && p.project.created_by === p.me;
  // Choreo and Takes as two labelled zones, once Practice exists (migration 057); the sample keeps one list for now.
  const zones = schema.choreo && (choreo || !p.project.is_sample);
  view.innerHTML = `<section class="page">
    ${projectHead(p, 'videos', `<button class="btn" data-invite>Invite</button><button class="btn primary" data-new-video>${ic('upload')}Upload video</button>`)}
    ${zones ? `<div class="panel-head video-zone-head"><div><h2>Choreo</h2><p class="muted">${schema.formations ? 'The original you learn from, and where everyone stands.' : 'The original you learn from. Loop a section, slow it down, mirror it.'}</p></div></div>
    ${choreo ? choreoCard({ projectId, choreo, canEdit: canChoreo(p) })
      : `<div class="choreo-hint"><span>${ic('loop')}<span>${canChoreo(p) ? 'Add the video your team learns from: a YouTube link or a video file.' : 'No choreo video yet. The project owner can add one.'}</span></span>${canChoreo(p) ? '<button class="btn small" data-add-choreo>Add a choreo video</button>' : ''}</div>`}
    ${schema.formations && (formationPlan || canEditFormations(p)) ? formationsRow(projectId, formationPlan) : ''}
    <div class="panel-head video-zone-head"><div><h2>Takes</h2><p class="muted">Videos your team films. Pause on any moment and leave feedback.</p></div></div>` : ''}
    ${videos.length ? `<div class="video-list">${videos.map((v) => {
      const takes = [...v.takes].sort((a, b) => b.number - a.number);
      const open = v.notes.filter((n) => n.status !== 'resolved').length;
      const canDelete = p.isOwner || v.created_by === p.me || sampleMine;
      return `<div class="video-item${canDelete ? ' has-more' : ''}"><a class="video-row" href="/app/p/${projectId}/v/${v.id}" data-link>
        <span class="video-thumb" ${takes[0] ? `data-thumb="${takes[0].id}"` : ''}><i aria-hidden="true">${ic('play', 'solo')}</i>${takes.length > 1 ? `<em>${takes.length} takes</em>` : ''}</span>
        <span class="video-copy"><b>${esc(v.title)}</b><small>${takes.length > 1 ? `${takes.length} takes · latest ${timeAgo(takes[0].created_at)}` : takes.length ? `Uploaded ${timeAgo(takes[0].created_at)}` : 'No video yet'}</small></span>
        <span class="pill ${open ? 'warn' : 'ok'}">${open ? `${open} open` : 'All clear'}</span><span class="chev">${ic('right', 'solo')}</span>
      </a>${canDelete ? `<button class="icon-btn row-more" data-row-more="${v.id}" aria-label="More actions for ${esc(v.title)}" title="More actions">${ic('more', 'solo')}</button>` : ''}</div>`;
    }).join('')}</div>`
    : p.isOwner
      ? empty('video', zones ? 'Upload your first take' : 'Add your first practice video', 'Upload a run-through, a section, or someone’s part. Every new take of the same piece goes into the same video.', `<button class="btn primary" data-new-video>${ic('upload')}Upload video</button>${!p.project.is_sample && sampleOffer() ? '<button class="btn" data-open-sample="empty-videos">See how it works in a sample</button>' : ''}`)
      : empty('video', 'No videos yet', 'When a video is uploaded here, you’ll get a notification. Have one of your own? Upload it to start getting feedback.', `<button class="btn primary" data-new-video>${ic('upload')}Upload video</button>`)}
  </section>`;
  $$('[data-new-video]').forEach((b) => b.addEventListener('click', () => createVideo(projectId)));
  $$('[data-row-more]').forEach((b) => b.addEventListener('click', async () => {
    const v = videos.find((x) => x.id === b.dataset.rowMore);
    const canRename = p.isOwner || v.created_by === p.me;
    const choice = await actionSheet({ title: v.title, anchor: b, actions: [...(canRename ? [{ value: 'rename', icon: 'pen', label: 'Rename' }] : []), { value: 'delete', label: 'Delete video', hint: `${v.takes.length > 1 ? `All ${v.takes.length} takes` : 'The video'} and its notes${schema.trash ? ' · Trash keeps it 30 days' : ''}`, danger: true }] });
    if (choice === 'rename') { if (await renameVideo(v)) renderProject(projectId); return; }
    if (choice !== 'delete') return;
    if (await confirmDeleteVideo({ projectId, projectTitle: p.project.title, video: v, takes: v.takes, afterUndo: () => renderProject(projectId) })) renderProject(projectId);
  }));
  $('[data-invite]')?.addEventListener('click', () => showInvite(projectId, p.project.title));
  $('[data-add-choreo]')?.addEventListener('click', async (e) => { if (await chooseChoreo({ projectId, anchor: e.currentTarget })) ctx.navigate(`/app/p/${projectId}/practice?from=added`); });
  $('[data-choreo-more]')?.addEventListener('click', async (e) => {
    if (await choreoMenu({ projectId, choreo, anchor: e.currentTarget })) renderProject(projectId);
  });
  // People who just joined get a short welcome once.
  const mine = p.members.find((m) => m.user_id === p.me);
  if (!p.isOwner && (ctx.state.justJoined === projectId || (mine?.joined_at && Date.now() - new Date(mine.joined_at) < 3 * 86400000))) {
    ctx.state.justJoined = null;
    memberWelcome(projectId, p.project, p.members);
  }
  paintThumbs([...videos.map((v) => [...v.takes].sort((a, b) => b.number - a.number)[0]), choreo?.kind === 'file' ? choreo.take : null].filter(Boolean));
  // Opened from Home's QR code or the "send to my phone" email: straight to the upload.
  const params = new URLSearchParams(location.search);
  if (params.get('upload') === '1') {
    params.delete('upload');
    history.replaceState(history.state, '', `${location.pathname}${params.toString() ? `?${params}` : ''}`);
    track('upload_link_opened', { from: params.get('ref') || 'qr' });
    createVideo(projectId);
  }
}

// Each row shows a still from its latest take; missing ones are made in the background.
export async function paintThumbs(latest) {
  const show = (takeId, url) => {
    const box = document.querySelector(`[data-thumb="${takeId}"]`);
    if (!box || box.querySelector('img')) return;
    const img = new Image();
    img.alt = '';
    img.onload = () => box.classList.add('has-img');
    img.src = url;
    box.prepend(img);
  };
  const urls = await thumbUrls(latest.map((t) => t.thumb_path));
  latest.forEach((t) => { if (urls[t.thumb_path]) show(t.id, urls[t.thumb_path]); });
  backfillThumbs(latest.filter((t) => !urls[t.thumb_path]).slice(0, 12), (t, url) => show(t.id, url));
}

export async function renderProjectNotes(projectId) {
  const { view, setCrumbs } = ctx;
  const status = new URLSearchParams(location.search).get('status') || 'todo';
  const [p, { data: notes, error }] = await Promise.all([
    loadProject(projectId),
    sb.from('notes').select(NOTE_SELECT).eq('project_id', projectId).order('created_at', { ascending: false }).limit(500)
  ]);
  if (error) throw error;
  setCrumbs([['Projects', '/app/projects'], [p.project.title, `/app/p/${projectId}`], ['Notes']]);
  const counts = { todo: notes.filter((n) => n.status !== 'resolved').length, resolved: notes.filter((n) => n.status === 'resolved').length, all: notes.length };
  const shown = notes.filter((n) => status === 'all' || (status === 'resolved' ? n.status === 'resolved' : n.status !== 'resolved'));
  const names = await namesFor(shown.map((n) => n.author_id));
  const base = `/app/p/${projectId}/notes`;
  view.innerHTML = `<section class="page">
    ${projectHead(p, 'notes')}
    <div class="filters"><div class="seg small" role="group" aria-label="Status">${[['todo', 'To do'], ['resolved', 'Fixed'], ['all', 'All']].map(([k, l]) => `<a href="${base}?status=${k}" data-link aria-selected="${k === status}">${l} <span>${counts[k]}</span></a>`).join('')}</div></div>
    ${shown.length ? `<div class="list">${shown.map((n) => noteRow(n, names, { showProject: false })).join('')}</div>`
      : notes.length ? empty('check_circle', 'All caught up', 'Nothing in this view.') : empty('note', 'No notes yet', 'Open a video, pause on a moment, and leave a note.', samplePeek('notes'))}
  </section>`;
}

export async function renderProjectPeople(projectId) {
  const { view, setCrumbs } = ctx;
  // Requests to join from a shared video (migration 040): owners decide here. Asked for alongside the project and
  // shown only to owners.
  const asksQ = schema.joinRequests ? Promise.resolve(sb.from('join_requests').select('id, user_id, requester_name, body, t_start, created_at, video_id, videos(title)').eq('project_id', projectId).eq('status', 'pending').order('created_at')) : null;
  asksQ?.catch(() => {});
  const [p, groups] = await Promise.all([loadProject(projectId), loadGroups(projectId)]);
  setCrumbs([['Projects', '/app/projects'], [p.project.title, `/app/p/${projectId}`], ['People']]);
  const { data: asks } = p.isOwner && asksQ
    ? await asksQ
    : { data: [] };
  view.innerHTML = `<section class="page">
    ${projectHead(p, 'people', '<button class="btn primary" data-invite>Invite people</button>')}
    ${(asks || []).length ? `<div class="panel join-asks"><div class="panel-head"><div><h2>Requests to join</h2><p class="muted">They opened a link you shared. Approving adds them as a member and posts their note, if they wrote one.</p></div></div>
      <div class="list">${asks.map((a) => `<div class="row join-ask" data-ask="${a.id}">
        ${avatar(a.requester_name || '?', a.user_id, 'sm')}<span class="row-main"><span class="row-title">${esc(a.requester_name || 'Someone')}</span><span class="row-meta">${a.video_id ? esc(a.videos?.title || 'A shared video') : 'Practice link'} · ${timeAgo(a.created_at)}</span>
          ${a.body ? `<span class="join-ask-note"><b>${fmtFine(Number(a.t_start || 0))}</b> ${esc(a.body)}</span>` : ''}</span>
        <span class="row-side"><button class="btn small ghost" data-ask-no="${a.id}">Decline</button><button class="btn small primary" data-ask-yes="${a.id}">Approve</button></span>
      </div>`).join('')}</div></div>` : ''}
    <div class="list">${p.members.map((m) => `<div class="row member-row">
      <a class="person" href="/app/people/${m.user_id}" data-link>${avatar(m.name, m.user_id, 'sm')}<span class="row-main"><span class="row-title">${esc(m.name)}${m.user_id === p.me ? ' <span class="tag">You</span>' : ''}</span><span class="row-meta">Joined ${timeAgo(m.joined_at)}</span></span></a>
      <span class="row-side"><span class="role ${m.role}">${m.role === 'owner' ? 'Owner' : 'Member'}</span>
        ${p.isOwner && m.user_id !== p.me ? `<button class="btn ghost small icon" data-member="${m.user_id}" aria-label="Manage ${esc(m.name)}">${ic('more', 'solo')}</button>` : ''}</span>
    </div>`).join('')}</div>
    <p class="fine left">Owners can rename or delete the project and remove people. Everyone can upload, leave notes, and invite.</p>
    ${groupsSection(p, groups)}
  </section>`;
  $('[data-invite]')?.addEventListener('click', () => showInvite(projectId, p.project.title));
  // Opened from the "invite your team" email: straight to the invite link.
  const params = new URLSearchParams(location.search);
  if (params.get('invite') === '1') {
    params.delete('invite');
    history.replaceState(history.state, '', `${location.pathname}${params.toString() ? `?${params}` : ''}`);
    track('invite_link_opened', { from: params.get('ref') || 'link' });
    showInvite(projectId, p.project.title);
  }
  $$('[data-ask-yes], [data-ask-no]').forEach((b) => b.addEventListener('click', async () => {
    const yes = Boolean(b.dataset.askYes);
    const ask = asks.find((a) => a.id === (b.dataset.askYes || b.dataset.askNo));
    if (yes) {
      const ok = await dialog({ title: 'Approve this request?', body: `<b>${esc(ask.requester_name || 'They')}</b> will join <b>${esc(p.project.title)}</b> as a member and can see all of its videos and notes.${ask.body ? ' Their note will be posted.' : ''}`, confirm: 'Approve' });
      if (!ok) return;
    }
    b.disabled = true;
    const { error } = await sb.rpc('decide_join_request', { p_request: ask.id, p_approve: yes });
    if (error) { b.disabled = false; return toast(friendlyError(error), 'error'); }
    toast(yes ? 'Approved. They’re in the project now.' : 'Request declined.');
    renderProjectPeople(projectId);
  }));
  wireGroups(projectId, p, groups, () => renderProjectPeople(projectId));
  $$('[data-member]').forEach((b) => b.addEventListener('click', async () => {
    const m = p.members.find((x) => x.user_id === b.dataset.member);
    // ⋯ on a person: a menu first, then a confirmation that says what happens. Handing over the project is never
    // the default button of the first thing that opens.
    const pick = await actionSheet({ title: m.name, anchor: b, actions: [
      { value: 'owner', icon: 'people', label: 'Make owner', hint: 'You stay on as a member' },
      { value: 'remove', icon: 'x', label: 'Remove from project', hint: 'Their notes stay', danger: true }
    ] });
    if (!pick) return;
    if (pick === 'owner' && !(await dialog({ title: `Make ${m.name} the owner?`, body: `<b>${esc(m.name)}</b> becomes the owner of ${esc(p.project.title)}. You’ll stay on as a member and can’t undo this yourself.`, confirm: 'Make owner' }))) return;
    if (pick === 'remove') {
      const sure = await dialog({ title: `Remove ${m.name}?`, body: 'They lose access to this project’s videos and notes. Their notes stay.', confirm: 'Remove', danger: true });
      if (!sure) return;
      const { error } = await sb.from('project_members').delete().eq('project_id', projectId).eq('user_id', m.user_id);
      if (error) return toast(friendlyError(error), 'error');
      toast(`${m.name} was removed.`);
    } else {
      const { error } = await sb.rpc('transfer_ownership', { p_project: projectId, p_user: m.user_id });
      if (error) return toast(friendlyError(error), 'error');
      toast(`${m.name} is now the owner.`);
    }
    renderProjectPeople(projectId);
  }));
}

export async function renderProjectSettings(projectId) {
  const { view, setCrumbs } = ctx;
  // The invites, and (when everyone in the project sees them) the share links, don't depend on the project's details:
  // they load alongside it.
  const linksTeam = schema.teamLinks;
  const linkQueries = () => Promise.all([
    sb.from('video_shares').select(`token, views, expires_at, revoked, created_by, video_id, videos(title)${linksTeam ? ', updated_by' : ''}`).eq('project_id', projectId).eq('revoked', false),
    sb.from('practice_shares').select(`token, views, expires_at, revoked, created_by${linksTeam ? ', updated_by' : ''}${schema.formationMedia ? ', page' : ''}`).eq('project_id', projectId).eq('revoked', false)
  ]);
  const invitesQ = Promise.resolve(sb.from('project_invites').select('code, created_at, expires_at, created_by').eq('project_id', projectId).eq('revoked', false).gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }));
  const linksEarly = linksTeam && schema.shareLinks ? linkQueries() : null;
  invitesQ.catch(() => {});
  linksEarly?.catch(() => {});
  const p = await loadProject(projectId);
  setCrumbs([['Projects', '/app/projects'], [p.project.title, `/app/p/${projectId}`], ['Settings']]);
  const { data: invites } = await invitesQ;
  // Every link that's open to anyone right now (061), for everyone in the project to see; who can share can turn
  // one off here too (064).
  const liveLink = (l) => !l.revoked && (!l.expires_at || new Date(l.expires_at) > new Date());
  const manageLinks = linksTeam ? canShareLinks(p.project, p.isOwner) : p.isOwner;
  const [{ data: takeLinks }, { data: practiceLinks }] = (p.isOwner || linksTeam) && schema.shareLinks
    ? await (linksEarly || linkQueries())
    : [{ data: [] }, { data: [] }];
  const links = [...(practiceLinks || []).filter(liveLink).map((l) => ({ ...l, kind: 'practice', page: l.page || 'practice' })), ...(takeLinks || []).filter(liveLink).map((l) => ({ ...l, kind: 'take' }))];
  const needsChoreo = links.some((l) => l.kind === 'practice' && l.page !== 'formations');
  const [names, practiceName] = await Promise.all([
    namesFor([...(invites || []).map((i) => i.created_by), ...links.map((l) => l.updated_by || l.created_by)]),
    needsChoreo ? loadChoreo(p.project).then(choreoTitle) : ''
  ]);
  const canRevoke = (i) => p.isOwner || i.created_by === p.me;
  // A project goes to the Trash first (migration 033); the sample keeps its own Remove sample.
  const trashable = schema.projectTrash && !p.project.is_sample;
  view.innerHTML = `<section class="page">
    ${projectHead(p, 'settings')}
    <div class="settings-stack">
      <section class="panel">
        <div class="panel-head"><div><h2>General</h2></div></div>
        <div class="image-row">
          ${projectMark(p.project, 'lg')}
          <div><b>Project image</b><p class="muted">Shown in the sidebar and on project cards. A square works best.</p>
            ${p.isOwner ? `<div class="image-actions"><button class="btn small" type="button" data-pick-image>${p.project.image_url ? 'Change image' : 'Upload image'}</button>${p.project.image_url ? '<button class="btn small ghost" type="button" data-remove-image>Remove</button>' : ''}</div><input type="file" accept="image/*" hidden data-image-file />` : '<p class="fine left">Only the owner can change it.</p>'}
          </div>
        </div>
        <form class="inline-form" data-rename-form>
          <label class="field"><span>Project name</span><input name="title" maxlength="120" value="${esc(p.project.title)}" ${p.isOwner ? '' : 'disabled'} required /></label>
          ${p.isOwner ? '<button class="btn" type="submit">Save</button>' : '<p class="fine left">Only the owner can rename the project.</p>'}
        </form>
      </section>
      <section class="panel">
        <div class="panel-head"><div><h2>Invite links</h2><p class="muted">Anyone with an active link can join. Links expire after 30 days.</p></div><button class="btn small" data-new-link>New link</button></div>
        ${invites?.length ? `<div class="list flush">${invites.map((i) => `<div class="row"><span class="row-main"><span class="row-title mono">…/join/${esc(i.code.slice(0, 6))}…</span><span class="row-meta">Created by ${esc(names[i.created_by] || 'someone')} · expires ${esc(inviteUntil(i.expires_at))}</span></span><span class="row-side"><button class="btn ghost small" data-copy-link="${esc(i.code)}">Copy</button>${canRevoke(i) ? `<button class="btn ghost small danger" data-revoke="${esc(i.code)}">Turn off</button>` : ''}</span></div>`).join('')}</div>`
          : '<p class="panel-empty">No active links.</p>'}
      </section>
      ${(p.isOwner || linksTeam) && !p.project.is_sample && schema.shareLinks ? `<section class="panel">
        <div class="panel-head"><div><h2>Shared links</h2><p class="muted">Anyone with one of these links can watch, no account needed. Turn one off and it stops opening.</p></div></div>
        ${links.length ? `<div class="list flush">${links.map((l) => `<div class="row"><span class="row-main"><span class="row-title"><span class="share-kind ${l.kind}">${l.kind === 'practice' ? (l.page === 'formations' ? 'Formations' : 'Practice') : 'Take'}</span> <span>${esc(l.kind === 'practice' ? (l.page === 'formations' ? p.project.title : practiceName) : (l.videos?.title || 'Video'))}</span></span><span class="row-meta">${`${l.views} ${l.views === 1 ? 'view' : 'views'} · ${l.expires_at ? `expires ${new Date(l.expires_at).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}` : 'never expires'} · last changed by ${esc(names[l.updated_by || l.created_by] || 'someone')}`}</span></span>
          <span class="row-side"><button class="btn small" data-copy-link="${l.token}">Copy</button>${manageLinks ? `<button class="btn small ghost" data-link-off="${l.kind}:${l.token}">Turn off</button>` : ''}</span></div>`).join('')}</div>`
          : '<p class="panel-empty">No links are on. Share a take or the Practice page from its Share button.</p>'}
        ${!p.isOwner ? (manageLinks ? '' : '<p class="fine left">Only the project owner can share with a link in this project.</p>')
          : linksTeam ? `<label class="row toggle-row"><span class="row-main"><span class="row-title">Members can share with a link</span><span class="row-meta">Anyone on the project can turn a take’s or the Practice page’s link on, change it, or turn it off. Turn this off to keep that to you.</span></span>
          <span class="switch"><input type="checkbox" data-members-share-links ${p.project.members_share_links !== false ? 'checked' : ''} /><i aria-hidden="true"></i></span></label>`
          : `<label class="row toggle-row"><span class="row-main"><span class="row-title">Members can share the Practice page</span><span class="row-meta">When it’s off, only you can make a Practice link. Anyone on the project can share takes.</span></span>
          <span class="switch"><input type="checkbox" data-members-share-practice ${p.project.members_share_practice ? 'checked' : ''} /><i aria-hidden="true"></i></span></label>`}
      </section>` : ''}
      ${p.isOwner && schema.formations ? `<section class="panel">
        <label class="row toggle-row"><span class="row-main"><span class="row-title">Members can change formations</span><span class="row-meta">Anyone on the project can move dancers, add formations, and change who’s where. When it’s off, only you can; everyone still sees them.</span></span>
          <span class="switch"><input type="checkbox" data-members-edit-formations ${p.project.members_edit_formations ? 'checked' : ''} /><i aria-hidden="true"></i></span></label>
      </section>` : ''}
      ${p.isOwner && !p.project.is_sample && schema.shareCards ? `<section class="panel">
        <label class="row toggle-row"><span class="row-main"><span class="row-title">Members can share progress cards</span><span class="row-meta">Anyone on the project can turn its takes into a progress image for Instagram and the like. Turn this off for choreography that’s secret until a show or competition.</span></span>
          <span class="switch"><input type="checkbox" data-share-cards ${p.project.allow_share_cards !== false ? 'checked' : ''} /><i aria-hidden="true"></i></span></label>
      </section>` : ''}
      <section class="panel danger-zone">
        <div class="panel-head"><div><h2>${p.isOwner ? 'Delete project' : 'Leave project'}</h2><p class="muted">${p.isOwner ? (trashable ? 'Moves it to the Trash for everyone. You can restore it within 30 days.' : 'Deletes every video, take, and note for everyone. This can’t be undone.') : 'You’ll lose access to its videos and notes. Ask for a new invite to come back.'}</p></div>
          <button class="btn danger" data-danger>${p.isOwner ? 'Delete project' : 'Leave project'}</button></div>
        ${p.isOwner && p.members.length > 1 ? '<p class="fine left">Want to step back instead? Make someone else the owner from the People tab, then leave.</p>' : ''}
      </section>
    </div>
  </section>`;
  wireImagePicker({
    folder: `projects/${projectId}`,
    save: (url) => sb.from('projects').update({ image_url: url }).eq('id', projectId),
    done: async (url) => { toast(url ? 'Project image updated.' : 'Project image removed.'); await ctx.refreshNav(); ctx.route(); }
  });
  $('[data-rename-form]').addEventListener('submit', async (event) => {
    event.preventDefault();
    const title = event.currentTarget.elements.namedItem('title').value.trim(); // form.title is the element's tooltip, not the field
    if (!title || title === p.project.title) return;
    const { error } = await sb.from('projects').update({ title }).eq('id', projectId);
    if (error) return toast(friendlyError(error), 'error');
    toast('Project renamed.');
    ctx.route();
  });
  $$('[data-copy-link]').forEach((b) => b.addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(`${location.origin}/app/s/${b.dataset.copyLink}`); toast('Link copied.'); } catch { toast('Couldn’t copy. Open the Share button instead.', 'error'); }
  }));
  $$('[data-link-off]').forEach((b) => b.addEventListener('click', async () => {
    const [kind, token] = b.dataset.linkOff.split(':');
    const { error } = await sb.from(kind === 'practice' ? 'practice_shares' : 'video_shares').update({ revoked: true }).eq('token', token);
    if (error) return toast(friendlyError(error), 'error');
    toast('Link turned off. It doesn’t open anymore.');
    ctx.route();
  }));
  $('[data-members-share-links]')?.addEventListener('change', async (event) => {
    const on = event.target.checked;
    const { error } = await sb.from('projects').update({ members_share_links: on }).eq('id', projectId);
    if (error) { event.target.checked = !on; return toast(friendlyError(error), 'error'); }
    toast(on ? 'Members can share with a link now.' : 'Only you can share with a link now.');
  });
  $('[data-members-edit-formations]')?.addEventListener('change', async (event) => {
    const on = event.target.checked;
    const { error } = await sb.from('projects').update({ members_edit_formations: on }).eq('id', projectId);
    if (error) { event.target.checked = !on; return toast(friendlyError(error), 'error'); }
    toast(on ? 'Everyone on the project can change formations now.' : 'Only you can change formations now.');
  });
  $('[data-members-share-practice]')?.addEventListener('change', async (event) => {
    const on = event.target.checked;
    const { error } = await sb.from('projects').update({ members_share_practice: on }).eq('id', projectId);
    if (error) { event.target.checked = !on; return toast(friendlyError(error), 'error'); }
    toast(on ? 'Members can share the Practice page now.' : 'Only you can share the Practice page now.');
  });
  $('[data-share-cards]')?.addEventListener('change', async (event) => {
    const on = event.target.checked;
    const { error } = await sb.from('projects').update({ allow_share_cards: on }).eq('id', projectId);
    if (error) { event.target.checked = !on; return toast(friendlyError(error), 'error'); }
    toast(on ? 'Members can share progress cards.' : 'Progress cards are off for this project.');
  });
  $('[data-new-link]').addEventListener('click', async () => {
    const { error } = await sb.from('project_invites').insert({ project_id: projectId });
    if (error) return toast(friendlyError(error), 'error');
    renderProjectSettings(projectId);
  });
  $$('[data-copy-link]').forEach((b) => b.addEventListener('click', async () => {
    const link = `${location.origin}/app/join/${b.dataset.copyLink}`;
    window.dataLayer?.push({ event: 'invite_link_shared', via: 'copy' });
    try { await navigator.clipboard.writeText(link); toast('Invite link copied.'); } catch { toast(link); }
  }));
  $$('[data-revoke]').forEach((b) => b.addEventListener('click', async () => {
    const { error } = await sb.from('project_invites').update({ revoked: true }).eq('code', b.dataset.revoke);
    if (error) return toast(friendlyError(error), 'error');
    toast('Link turned off. It no longer works.');
    renderProjectSettings(projectId);
  }));
  $('[data-danger]').addEventListener('click', async () => {
    if (p.isOwner && trashable) {
      const title = p.project.title;
      const sure = await dialog({ title: 'Delete this project?', body: `<b>${esc(title)}</b> and everything in it disappear for everyone in this project. It stays in your Trash for 30 days, so you can restore it exactly as it was.`, confirm: 'Delete project', danger: true });
      if (!sure) return;
      const { error } = await sb.rpc('trash_item', { p_kind: 'project', p_id: projectId });
      if (error) return toast(friendlyError(error), 'error');
      track('project_deleted', { trash: true });
      await ctx.refreshNav();
      ctx.navigate('/app/projects');
      toast(`“${title}” moved to Trash.`, 'info', { label: 'Undo', run: () => restoreFromTrash('project', projectId, async () => { await ctx.refreshNav(); ctx.navigate(`/app/p/${projectId}`); }) });
      return;
    }
    if (p.isOwner) {
      const sure = await dialog({ title: 'Delete this project?', body: `Every video, take, and note in <b>${esc(p.project.title)}</b> will be deleted for everyone. This can’t be undone.`, confirm: 'Delete project', danger: true });
      if (!sure) return;
      const { error } = await sb.from('projects').delete().eq('id', projectId);
      if (error) return toast(friendlyError(error), 'error');
      toast('Project deleted.');
    } else {
      const sure = await dialog({ title: 'Leave this project?', body: 'You’ll lose access to its videos and notes. Ask for a new invite link to come back.', confirm: 'Leave project', danger: true });
      if (!sure) return;
      const { error } = await sb.from('project_members').delete().eq('project_id', projectId).eq('user_id', p.me);
      if (error) return toast(friendlyError(error), 'error');
    }
    ctx.navigate('/app/projects');
  });
}

// Words that don't tell two videos apart ("take 2", "v3", "final", dates).
const titleWords = (title) => title.toLowerCase().replace(/\b(take|v|ver|version)\s*\d+\b|\b(final|new|again|retake)\b|\d{1,4}[./-]\d{1,2}([./-]\d{1,4})?/g, ' ')
  .split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1);

// Is this upload probably another take of a video that's already here?
function suggestStack(title, videos, lastViewedId) {
  const words = new Set(titleWords(title));
  let best = null;
  for (const v of videos) {
    const other = new Set(titleWords(v.title));
    const shared = [...words].filter((w) => other.has(w)).length;
    const score = shared / Math.max(1, Math.min(words.size, other.size));
    if (score >= 0.6 && (!best || score > best.score)) best = { video: v, score };
  }
  if (best) return best.video;
  // No title match: offer the video they were just looking at, if it's still here.
  return videos.find((v) => v.id === lastViewedId) || null;
}

// "Run-through · Nov 16": the day it was filmed (the file's date), not the day it's uploaded.
const runThrough = (date) => `Run-through · ${date.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
// A file name worth keeping as the video's name ("Chorus 1 full.mp4" → "Chorus 1 full"), or null for the ones
// cameras and phones make up (IMG_4127, VID_20261116_1902, PXL_…, Screen Recording…, a string of digits).
function nameFromFile(fileName) {
  const base = String(fileName || '').replace(/\.[a-z0-9]{2,4}$/i, '').trim();
  if (/^(img|vid|mov|mvi|dsc|dscn|pxl|dji|gopr|gx|gh|mvimg|video|clip|movie|trim|copy|untitled|screen ?recording|screen ?shot|rpreplay|record|recording)\b/i.test(base.replace(/[_-]/g, ' '))) return null;
  const words = base.replace(/[_]+/g, ' ').replace(/\s*-\s*/g, ' - ').replace(/\s+/g, ' ').trim();
  // Needs a real word once "final", "take 2", "v3", "edit" and the like are set aside (Korean words count at 2 letters).
  const meaningful = words.replace(/\b(take|v|ver|version|vid|clip)\s*\d+\b|\b(final|new|again|retake|edit|edited|export|copy|draft|test)\b/gi, ' ');
  if (!/[a-z]{3,}|[\p{Script=Hangul}\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]{2,}/iu.test(meaningful) || /^[0-9a-f-]{16,}$/i.test(base)) return null;
  const name = words.charAt(0).toUpperCase() + words.slice(1);
  return name.length > 80 ? `${name.slice(0, 79).trim()}…` : name;
}

// request: answer a request. Your first upload becomes your submission; later ones are its next takes.
export async function createVideo(projectId, { request = null, name = null } = {}) {
  if (request) {
    const { data: mine } = await sb.from('videos').select('id, title, takes(count)').eq('request_id', request.id).eq('created_by', ctx.state.session.user.id).limit(1).maybeSingle();
    if (mine) return resubmit(projectId, mine, request);
  }
  // The name is filled in for you and follows the file you pick (below), until you type your own.
  const autoName = runThrough(new Date());
  let suggested = request ? null : name || autoName; // what's in the field now, if you haven't changed it
  let generic = !request && !name; // a dated "Run-through" says nothing about which video this is
  const values = await dialog({
    title: request ? `Submit: ${request.title}` : 'Upload video',
    body: request ? (request.due_at ? `Due ${new Date(request.due_at).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}.` : 'Your video goes to everyone on the project.') : 'Re-shooting something you already uploaded? Open that video and use <b>Upload new take</b> — its open notes come along.',
    // The video first (what people reach for), then a name that's already filled in and easy to change.
    fields: [
      { name: 'file', label: 'Video', type: 'file', accept: 'video/mp4,video/quicktime,video/webm', required: true, hint: FILE_HINT,
        onChange: (file, field) => {
          const input = field('title');
          if (!file || suggested === null || input.value.trim() !== suggested) return; // you've named it yourself
          const fromFile = nameFromFile(file.name);
          suggested = fromFile || runThrough(file.lastModified ? new Date(file.lastModified) : new Date());
          generic = !fromFile;
          input.value = suggested;
          input.dataset.suggested = suggested;
        } },
      { name: 'title', label: 'Name', placeholder: 'Full run-through', required: true, select: true, value: request ? `${request.title} — ${ctx.state.profile.display_name}` : name || autoName },
      ...(request ? noteField(request) : [])
    ],
    confirm: 'Upload'
  });
  if (!values) return;
  const problem = checkTakeFile(values.file);
  if (problem) return toast(problem, 'error');
  const { data: existing } = await notChoreo(sb.from('videos').select('id, title, takes(count)')).eq('project_id', projectId);
  let lastViewed = null;
  try { lastViewed = localStorage.getItem(`looproom:lastVideo:${projectId}`); } catch {}
  // A name left as filled in says nothing about which video this is, so don't match on it.
  const match = request ? null : suggestStack(generic && values.title === suggested ? '' : values.title, existing || [], lastViewed);
  if (match) {
    const next = (match.takes[0]?.count ?? 0) + 1;
    const choice = await dialog({
      title: `Is this a new take of “${match.title}”?`,
      body: `It would become <b>Take ${next}</b>, and notes that aren’t fixed yet will carry over so you can check what changed.`,
      confirm: `Yes, add as Take ${next}`,
      extra: 'No, it’s a new video'
    });
    if (!choice) return;
    if (!choice.extra) {
      try {
        const added = await withUploadBar(`${match.title} · Take ${next}`, (stage, signal) => uploadTake({ projectId, videoId: match.id, file: values.file, onStage: stage, signal }));
        toast(`Take ${added.number} is up. Open notes came along.`);
        return ctx.navigate(`/app/p/${projectId}/v/${match.id}?take=${added.number}`);
      } catch (err) {
        if (wasCanceled(err)) return toast('Upload canceled.');
        return toast(friendlyError(err), 'error');
      }
    }
  }
  const { data: video, error } = await sb.from('videos').insert({ project_id: projectId, title: values.title, ...(request ? { request_id: request.id } : {}) }).select('id').single();
  if (error) return toast(friendlyError(error), 'error');
  try {
    await withUploadBar(values.title, (stage, signal) => uploadTake({ projectId, videoId: video.id, file: values.file, onStage: stage, signal, message: values.message }));
    if (request) {
      toast(`Submitted for “${request.title}”.`);
      return ctx.navigate(`/app/p/${projectId}/v/${video.id}`);
    }
    toast('Uploaded. Pause on a moment and add your first note.');
    ctx.navigate(`/app/p/${projectId}/v/${video.id}`);
    inviteAfterFirstVideo(projectId);
  } catch (err) {
    // A stopped upload can be resumed from the video's page; anything else leaves nothing worth keeping.
    if (wasCanceled(err)) {
      await sb.from('videos').delete().eq('id', video.id);
      return toast('Upload canceled.');
    }
    if (err.resumable) {
      toast(err.message, 'error');
      return ctx.navigate(`/app/p/${projectId}/v/${video.id}`);
    }
    await sb.from('videos').delete().eq('id', video.id);
    toast(friendlyError(err), 'error');
  }
}

// A line for the person who asked, sent with the video ("Marked the jump, knee's still sore"). Optional.
function noteField(request, retake = false) {
  if (!schema.assignLoop) return [];
  const who = (request.author_name || '').split(' ')[0];
  return [{ name: 'message', label: who ? `Note for ${who}` : 'Note', type: 'textarea', rows: 2, max: 500,
    placeholder: retake ? 'Fixed the arms. Still working on the turn.' : 'Marked the jump, my knee’s still sore.', hint: 'Optional. Shown with your video.' }];
}

// Already submitted to this request: the new file becomes the next take of that video.
async function resubmit(projectId, video, request) {
  const next = (video.takes[0]?.count ?? 0) + 1;
  const values = await dialog({
    title: `Upload Take ${next}`,
    body: `You already submitted <b>${esc(video.title)}</b>. This becomes Take ${next}, and notes that aren’t fixed yet come along.`,
    fields: [{ name: 'file', label: 'Video', type: 'file', accept: 'video/mp4,video/quicktime,video/webm', required: true, hint: FILE_HINT }, ...noteField(request, true)],
    confirm: `Upload Take ${next}`
  });
  if (!values) return;
  const problem = checkTakeFile(values.file);
  if (problem) return toast(problem, 'error');
  try {
    const added = await withUploadBar(`${video.title} · Take ${next}`, (stage, signal) => uploadTake({ projectId, videoId: video.id, file: values.file, onStage: stage, signal, message: values.message }));
    toast(`Take ${added.number} submitted for “${request.title}”.`);
    ctx.navigate(`/app/p/${projectId}/v/${video.id}?take=${added.number}`);
  } catch (err) {
    if (wasCanceled(err)) return toast('Upload canceled.');
    toast(friendlyError(err), 'error');
  }
}

// The live invite link, if there is one. Looking never makes one: a link exists only once someone copies,
// shares or shows it (or presses New link in Settings).
async function liveInvite(projectId) {
  const { data } = await sb.from('project_invites').select('code, expires_at').eq('project_id', projectId).eq('revoked', false)
    .gt('expires_at', new Date().toISOString()).order('created_at', { ascending: false }).limit(1).maybeSingle();
  return data || null;
}
const joinLink = (invite) => ({ link: `${location.origin}/app/join/${invite.code}`, expires_at: invite.expires_at });
// When an invite date is shown: "February 1", with the year only when it isn't this year.
export const inviteUntil = (at) => {
  const d = new Date(at);
  return d.toLocaleDateString('en-US', { month: 'long', day: 'numeric', ...(d.getFullYear() !== new Date().getFullYear() ? { year: 'numeric' } : {}) });
};

// Reuse a live invite link if there is one, so everyone shares the same link; make one only when it's needed.
export async function inviteLink(projectId) {
  let invite = await liveInvite(projectId);
  if (!invite) {
    const { data, error } = await sb.from('project_invites').insert({ project_id: projectId }).select('code, expires_at').single();
    if (error) throw error;
    invite = data;
  }
  return joinLink(invite);
}

// One tap from wherever the need comes up (an @mention, a lone video, a request): the link is copied, nothing else opens.
export async function copyInvite(projectId, from) {
  let invite;
  try { invite = await inviteLink(projectId); } catch (error) { toast(friendlyError(error), 'error'); return null; }
  track('invite_link_shared', { via: 'copy', from });
  try { await navigator.clipboard.writeText(invite.link); toast('Invite link copied. Send it to anyone you want feedback from.'); }
  catch { await showInvite(projectId, ctx.state.projects.find((p) => p.id === projectId)?.title || ''); }
  return invite.link;
}

// Right after the first video goes up in a project nobody else is in yet: the moment an invite makes sense,
// because teammates arrive to something they can watch. Once per project; not for people practicing alone.
async function inviteAfterFirstVideo(projectId) {
  const project = ctx.state.projects.find((p) => p.id === projectId);
  if (!project || project.is_sample || onboarding().team === 'solo' || seen(`invite_prompt:${projectId}`)) return;
  const members = await loadMembers(projectId).catch(() => []);
  if (members.length !== 1) return;
  markSeen(`invite_prompt:${projectId}`);
  showInvite(projectId, project.title, {
    heading: 'Your video is up. Invite people to leave feedback.',
    body: 'They’ll see your video as soon as they join and can leave feedback on any moment.',
    from: 'first_video',
    later: 'Later'
  });
}

// The invite box, built like Google Docs' or Notion's Share box: one field takes a name (people you've worked
// with, added straight in) or email addresses (dancerly emails them the link in your name). Below it, the invites
// you sent and whether each person joined, then the link itself for group chats and the QR code for the studio.
export async function showInvite(projectId, title, { heading = null, body = null, from = 'invite_dialog', later = 'Done' } = {}) {
  // Opening the box doesn't make a link: Copy, Share and QR code make it the first time they're used.
  let invite = null;
  try { const live = await liveInvite(projectId); if (live) invite = joinLink(live); } catch { /* shown as not made yet */ }
  const linkNote = (inv) => inv
    ? `Anyone with the link can join with just their name and email. Works until ${esc(inviteUntil(inv.expires_at))}.`
    : 'Anyone with the link can join with just their name and email. The link is made when you copy or share it.';
  // Inviting to a different project is a switch in the title, as in Notion's Share box: no step before the box.
  const others = (ctx.state.projects || []).filter((p) => !p.is_sample && p.id !== projectId);
  const el = document.createElement('dialog');
  el.className = 'dialog invite-dialog';
  el.innerHTML = `<div class="dialog-card">
    ${heading ? `<h2>${esc(heading)}</h2>` : `<h2>Invite people to ${others.length ? `<button type="button" class="invite-project" data-switch-project aria-haspopup="menu" title="Invite to another project"><b>${esc(title)}</b>${ic('down', 'solo')}</button>` : `<b>${esc(title)}</b>`}</h2>`}
    ${body ? `<p>${body}</p>` : ''}
    <div class="invite-add">
      <label class="known-field">${ic('search')}<input type="text" class="known-search" data-invite-input placeholder="Email address" aria-label="Email address" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="send" /><button type="button" class="known-clear" data-known-clear hidden aria-label="Clear" title="Clear">${ic('x', 'solo')}</button></label>
      <div class="invite-send" data-send-row hidden>
        <span class="invite-send-icon">${ic('mail', 'solo')}</span>
        <span class="invite-send-main" data-send-text></span>
        <button type="button" class="btn primary small" data-send>Send invite</button>
      </div>
      <div class="known-list" data-known-list hidden></div>
    </div>
    <div class="invite-sent" data-sent hidden><p class="invite-label">Invites you sent</p><div class="known-list" data-sent-list></div></div>
    <div class="invite-link-block">
      <p class="invite-label">Or share a link</p>
      <div class="copy-row"><input readonly value="${esc(invite?.link || '')}" placeholder="${esc(location.host)}/app/join/…" aria-label="Invite link" data-link-input /><button class="btn" data-copy>Copy</button></div>
      <div class="invite-more">${navigator.share ? `<button class="btn small" data-share>${ic('upload')}Share…</button>` : ''}<button class="btn small" data-qr-open>${ic('qr')}QR code</button></div>
      <p class="fine left" data-link-note>${linkNote(invite)}</p>
    </div>
    <div class="dialog-actions"><button class="btn ghost" data-close>${esc(later)}</button></div></div>`;
  document.body.append(el);
  el.showModal();
  // The dialog focuses its first control, the project switch: start in the field on computers, nowhere on phones
  // (no keyboard over the box; most people came to share the link).
  const field = el.querySelector('[data-invite-input]');
  if (matchMedia('(pointer: coarse)').matches) document.activeElement?.blur(); else field.focus();
  const added = wireInviteBox(el, projectId, title);
  const ensure = async () => {
    if (invite) return invite;
    try { invite = await inviteLink(projectId); } catch (error) { toast(friendlyError(error), 'error'); return null; }
    el.querySelector('[data-link-input]').value = invite.link;
    el.querySelector('[data-link-note]').innerHTML = linkNote(invite);
    return invite;
  };
  el.querySelector('[data-copy]').addEventListener('click', async () => {
    const made = await ensure(); if (!made) return;
    track('invite_link_shared', { via: 'copy', from });
    try { await navigator.clipboard.writeText(made.link); toast('Invite link copied. Send it to anyone you want feedback from.'); } catch { el.querySelector('[data-link-input]').select(); toast('Press Ctrl+C to copy the link.'); }
  });
  el.querySelector('[data-share]')?.addEventListener('click', async () => {
    const made = await ensure(); if (!made) return;
    track('invite_link_shared', { via: 'share', from });
    navigator.share({ title: 'dancerly', text: `Join ${title} on dancerly`, url: made.link }).catch(() => {});
  });
  el.querySelector('[data-qr-open]').addEventListener('click', async () => {
    const made = await ensure(); if (!made) return;
    track('invite_link_shared', { via: 'qr', from });
    showInviteQr(made.link, title, made.expires_at);
  });
  el.querySelector('[data-close]').addEventListener('click', () => el.close());
  el.querySelector('[data-switch-project]')?.addEventListener('click', async (e) => {
    const all = (ctx.state.projects || []).filter((p) => !p.is_sample);
    const id = await actionSheet({ title: 'Invite to', anchor: e.currentTarget, actions: all.map((p) => ({ value: p.id, label: p.title, icon: 'folder', checked: p.id === projectId })) });
    if (!id || id === projectId) return;
    el.close();
    const next = all.find((p) => p.id === id);
    showInvite(next.id, next.title, { from, later });
  });
  el.addEventListener('close', () => {
    el.remove();
    // Someone was added: the page behind (members, avatars) should show them.
    if (added.size) ctx.route();
  });
}

// Email addresses in whatever was typed or pasted ("a@x.com, b@y.com", one per line, "Name <a@x.com>").
const EMAIL_RE = /^[^\s@,;<>"]+@[^\s@,;<>"]+\.[^\s@,;<>"]{2,}$/;
function parseEmails(value) {
  const tokens = value.replace(/[<>]/g, ' ').split(/[\s,;]+/).filter((t) => t.includes('@'));
  const good = [...new Set(tokens.filter((t) => EMAIL_RE.test(t)).map((t) => t.toLowerCase()))];
  return { good, bad: tokens.filter((t) => !EMAIL_RE.test(t)) };
}

function wireInviteBox(el, projectId, title) {
  const added = new Set();
  const input = el.querySelector('[data-invite-input]');
  const clear = el.querySelector('[data-known-clear]');
  const list = el.querySelector('[data-known-list]');
  const sendRow = el.querySelector('[data-send-row]');
  const sendText = el.querySelector('[data-send-text]');
  const sendBtn = el.querySelector('[data-send]');
  let people = [];

  // People you've worked with (migration 051): the five most recent, then whoever matches the name typed.
  const row = (p) => `<div class="known-row">${avatar(p.display_name, p.user_id, 'sm')}<span class="known-main"><b>${esc(p.display_name)}</b><small>${esc(p.shared_project)}</small></span>${added.has(p.user_id)
    ? `<span class="known-done">${ic('check')}Added</span>`
    : `<button type="button" class="btn small" data-add="${p.user_id}">Add</button>`}</div>`;
  const paint = () => {
    const q = input.value;
    clear.hidden = !q;
    const { good, bad } = parseEmails(q);
    const emailMode = q.includes('@');
    sendRow.hidden = !emailMode;
    if (emailMode) {
      sendBtn.disabled = !good.length;
      const who = good.length === 1 ? `<b>${esc(good[0])}</b>` : `<b>${good.length} people</b>`;
      sendText.innerHTML = good.length
        ? `<span>${`Email an invite to ${who}`}</span>${bad.length ? `<small class="invite-bad">Not an email address: ${esc(bad.join(', '))}</small>` : ''}`
        : `<span class="muted">Finish typing the email address</span>`;
    }
    const shown = emailMode ? [] : people.filter((p) => nameMatches(p.display_name, q)).slice(0, q.trim() ? 8 : 5);
    list.hidden = emailMode || (!shown.length && !q.trim());
    list.innerHTML = shown.length ? shown.map(row).join('')
      : `<p class="known-empty">${people.length ? 'No one by that name. Type their email to send an invite.' : 'Type an email address to send an invite.'}</p>`;
  };
  sb.rpc('people_i_know', { p_project: projectId }).then(({ data, error }) => {
    if (error || !data?.length) return;
    people = data.sort((a, b) => String(b.last_together).localeCompare(String(a.last_together)));
    // There are people to find by name now, so the field says so.
    input.placeholder = 'Name or email';
    input.setAttribute('aria-label', input.placeholder);
    paint();
  });
  input.addEventListener('input', paint);
  // Phones: don't open the keyboard over the box; most people came to share the link.
  if (matchMedia('(pointer: coarse)').matches) input.blur();
  clear.addEventListener('click', () => { input.value = ''; paint(); input.focus(); });

  list.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-add]');
    if (!b) return;
    b.disabled = true;
    const person = people.find((p) => p.user_id === b.dataset.add);
    const { error } = await sb.rpc('add_project_member', { p_project: projectId, p_user: b.dataset.add });
    if (error) { b.disabled = false; return toast(friendlyError(error), 'error'); }
    added.add(b.dataset.add);
    track('member_added_directly', { from: 'invite_dialog' });
    toast(`Added ${person?.display_name || 'them'} to ${title}.`);
    paint();
  });

  // Email invites (send-invite function, migration 052).
  const send = async (emails, button, fromInput = false) => {
    button.disabled = true;
    const { data, error } = await sb.functions.invoke('send-invite', { body: { project_id: projectId, emails, lang: 'en' } });
    button.disabled = false;
    if (error) {
      let msg = 'Couldn’t send the invite. Try again, or share the link.';
      try { msg = (await error.context.json()).error || msg; } catch {}
      return toast(msg, 'error');
    }
    const by = (s) => (data.results || []).filter((r) => r.status === s).map((r) => r.email);
    const sent = by('sent'), recent = by('recent'), failed = [...by('failed'), ...by('invalid')];
    if (sent.length) {
      track('invite_email_sent', { count: sent.length });
      toast((sent.length === 1 ? `Invite sent to ${sent[0]}.` : `Invites sent to ${sent.length} people.`));
    }
    if (recent.length) toast(`Already sent to ${recent.join(', ')} today. You can resend tomorrow.`);
    if (by('you').length) toast('That’s your own email.');
    if (failed.length) toast(`Couldn’t send to ${failed.join(', ')}. Check the address.`, 'error');
    // Sent from the field: clear it, keeping anything that wasn't an address so it can be fixed.
    if (sent.length && fromInput) { input.value = parseEmails(input.value).bad.join(', '); paint(); }
    paintSent();
  };
  sendBtn.addEventListener('click', () => send(parseEmails(input.value).good, sendBtn, true));
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.isComposing && input.value.includes('@')) { e.preventDefault(); if (!sendBtn.disabled) sendBtn.click(); }
  });

  // Invites you sent from here, and whether each person has joined. Resend after a day if they haven't.
  const sentBox = el.querySelector('[data-sent]');
  const sentList = el.querySelector('[data-sent-list]');
  const paintSent = async () => {
    const { data, error } = await sb.rpc('my_sent_invites', { p_project: projectId });
    if (error || !data?.length) { sentBox.hidden = true; return; }
    sentBox.hidden = false;
    sentList.innerHTML = data.slice(0, 5).map((i) => `<div class="known-row"><span class="invite-avatar">${ic(i.joined ? 'check' : 'mail', 'solo')}</span><span class="known-main"><b>${esc(i.email)}</b><small>${i.joined ? 'Joined' : `Invited ${timeAgo(i.sent_at)}`}</small></span>${!i.joined && Date.now() - Date.parse(i.sent_at) > 864e5 ? `<button type="button" class="btn small ghost" data-resend="${esc(i.email)}">Resend</button>` : ''}</div>`).join('');
  };
  sentList.addEventListener('click', (e) => {
    const b = e.target.closest('[data-resend]');
    if (b) send([b.dataset.resend], b);
  });
  paintSent();
  paint();
  return added;
}

// ---------- Invite QR: one code per project, the same one everyone in it sees ----------
// Made for the studio: a full-screen code to hold up or put on the TV, and a poster to print or post.
// Scans are tagged ?ref=qr_invite, so signups from it show up as such in the admin alerts.
const qrUrl = (link) => `${link}${link.includes('?') ? '&' : '?'}ref=qr_invite`;
async function makeQr(text) {
  const { default: qrcode } = await import('../vendor/qrcode-generator-1.4.4.js');
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  return qr;
}

export async function showInviteQr(link, title, expiresAt) {
  let qr;
  try { qr = await makeQr(qrUrl(link)); } catch { return toast('Couldn’t make the QR code. Copy the link instead.', 'error'); }
  const until = inviteUntil(expiresAt);
  const el = document.createElement('dialog');
  el.className = 'qr-full';
  el.innerHTML = `<div class="qr-full-card">
    <img class="qr-full-logo" src="/logo-wordmark.png" alt="dancerly" width="542" height="128" />
    <p class="qr-full-eyebrow">Scan to join</p>
    <h2 class="qr-full-title">${esc(title)}</h2>
    <div class="qr-full-code">${qr.createSvgTag({ cellSize: 8, margin: 2, scalable: true })}</div>
    <p class="qr-full-help">Point your phone’s camera at the code. No app to install.</p>
    <p class="qr-full-until">Works until ${esc(until)}</p>
    <div class="qr-full-actions"><button class="btn" data-qr-poster>${ic('download')}Save as poster</button><button class="btn primary" data-qr-close>Done</button></div>
  </div>`;
  document.body.append(el);
  el.showModal();
  el.querySelector('[data-qr-close]').addEventListener('click', () => el.close());
  el.addEventListener('click', (e) => { if (e.target === el) el.close(); });
  el.querySelector('[data-qr-poster]').addEventListener('click', async (e) => {
    const b = e.currentTarget;
    b.disabled = true;
    try { await savePoster(qr, title, until); } catch { toast('Couldn’t save the poster. Try a screenshot instead.', 'error'); }
    b.disabled = false;
  });
  el.addEventListener('close', () => el.remove());
}

// A 1080×1350 image (fits Instagram and prints fine): logo, the project, the code, and how to use it.
async function savePoster(qr, title, until) {
  const W = 1080, H = 1350;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#f2f2ff'; g.fillRect(0, 0, W, 300);
  const logo = new Image();
  logo.src = '/logo-wordmark.png';
  await logo.decode().catch(() => {});
  if (logo.naturalWidth) g.drawImage(logo, (W - 300) / 2, 96, 300, 300 * (logo.naturalHeight / logo.naturalWidth));
  const font = (w, px) => `${w} ${px}px Inter, -apple-system, "Segoe UI", "Apple SD Gothic Neo", "Noto Sans KR", sans-serif`;
  g.textAlign = 'center';
  g.fillStyle = '#5b5ce2'; g.font = font(700, 34);
  g.fillText('SCAN TO JOIN', W / 2, 250);
  g.fillStyle = '#15171b'; g.font = font(800, 64);
  const name = title.length > 26 ? `${title.slice(0, 25)}…` : title;
  g.fillText(name, W / 2, 400);
  // The code itself, drawn module by module so it stays sharp.
  const n = qr.getModuleCount(), size = 640, cell = Math.floor(size / (n + 4)), side = cell * (n + 4);
  const x0 = Math.round((W - side) / 2), y0 = 470; // whole pixels, so the modules meet without seams
  g.fillStyle = '#ffffff'; g.fillRect(x0, y0, side, side);
  g.strokeStyle = '#e6e8ec'; g.lineWidth = 3; g.strokeRect(x0, y0, side, side);
  g.fillStyle = '#15171b';
  for (let r = 0; r < n; r++) for (let col = 0; col < n; col++) if (qr.isDark(r, col)) g.fillRect(x0 + (col + 2) * cell, y0 + (r + 2) * cell, cell, cell);
  g.fillStyle = '#3b4048'; g.font = font(500, 34);
  g.fillText('Point your phone’s camera at the code to join.', W / 2, y0 + side + 80);
  g.fillText('Watch our practice videos and leave feedback on the count.', W / 2, y0 + side + 128);
  g.fillStyle = '#8b93a3'; g.font = font(500, 26);
  g.fillText(`Works until ${until} · dancerly.app`, W / 2, H - 60);
  const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/png'));
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `${title.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || 'dancerly'}-invite-qr.png`;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  toast('Poster saved.');
}

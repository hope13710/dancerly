// Requests: "everyone send a run-through of the chorus by Friday 6pm".
// A submission is a video linked to the request; re-uploading adds a take to it.
import { sb, $, $$, esc, timeAgo, toast, friendlyError, dialog, actionSheet, loadMembers, avatar, enterConfirms, schema, notChoreo, Unavailable, cols } from '../client.js';
import { ctx } from '../ctx.js';
import { samplePeek } from '../onboarding.js';
import { loadProject, projectHead, createVideo, copyInvite } from './project.js';
import { empty, noSample } from './shared.js';
import { loadGroups } from './groups.js';
import { ic } from '../icons.js';

const STATUS = {
  missing: ['Not submitted', ''],
  overdue: ['Late', 'danger'],
  submitted: ['Submitted', 'info'],
  reviewed: ['Reviewed', 'warn'],
  fixed: ['All fixed', 'ok']
};
const pill = (key) => `<span class="pill ${STATUS[key][1]}">${STATUS[key][0]}</span>`;

export function dueLabel(iso) {
  if (!iso) return 'No due date';
  const d = new Date(iso);
  const ms = d - Date.now();
  const when = d.toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  if (ms < 0) return `Was due ${when}`;
  if (ms < 864e5) return `Due in ${Math.max(1, Math.round(ms / 36e5))}h · ${when}`;
  return `Due ${when}`;
}
const dueClass = (r) => (r.status === 'active' && r.due_at && new Date(r.due_at) < new Date() ? 'overdue' : r.status === 'active' && r.due_at && new Date(r.due_at) - Date.now() < 864e5 ? 'soon' : '');

// Who the request is for, and where each of them stands.
export function submissionsFor(request, members, videos) {
  // "Everyone" means everyone except the person asking.
  const people = request.everyone ? members.filter((m) => m.user_id !== request.created_by) : members.filter((m) => (request.request_assignees || []).some((a) => a.user_id === m.user_id));
  const late = request.due_at && new Date(request.due_at) < new Date();
  return people.map((m) => {
    const video = videos.find((v) => v.request_id === request.id && v.created_by === m.user_id);
    let state = late ? 'overdue' : 'missing';
    if (video) {
      const others = (video.notes || []).filter((n) => n.author_id !== m.user_id);
      state = !others.length ? 'submitted' : others.every((n) => n.status === 'resolved') ? 'fixed' : 'reviewed';
    }
    const takes = video ? [...video.takes].sort((a, b) => b.number - a.number) : [];
    return { member: m, video, state, latest: takes[0] || null };
  });
}

async function loadRequests(projectId) {
  const [{ data: requests, error }, { data: videos, error: vErr }] = await Promise.all([
    sb.from('requests').select(cols('id, project_id, title, brief, due_at, everyone, status, created_by, created_at, closed_at, last_reminded_at, reference_video_id, reference_take_id, reference_choreo, reference_section_id, audience, repeat_weekly, request_assignees(user_id)')).eq('project_id', projectId).order('created_at', { ascending: false }),
    sb.from('videos').select(cols('id, title, created_by, request_id, takes(id, number, created_at, message), notes(status, author_id)')).eq('project_id', projectId).not('request_id', 'is', null)
  ]);
  if (error || vErr) throw error || vErr;
  return { requests, videos };
}

// ---------- Project › Requests ----------
export async function renderProjectRequests(projectId) {
  const { view, setCrumbs } = ctx;
  const me = ctx.state.session.user.id;
  const show = new URLSearchParams(location.search).get('show') === 'closed' ? 'closed' : 'active';
  const [p, { requests, videos }] = await Promise.all([loadProject(projectId), loadRequests(projectId)]);
  setCrumbs([['Projects', '/app/projects'], [p.project.title, `/app/p/${projectId}`], ['Assignments']]);
  const shown = requests.filter((r) => r.status === show)
    .sort((a, b) => (show === 'active' ? (a.due_at || '9999').localeCompare(b.due_at || '9999') : b.closed_at?.localeCompare(a.closed_at || '') || 0));
  const counts = { active: requests.filter((r) => r.status === 'active').length, closed: requests.filter((r) => r.status === 'closed').length };
  const base = `/app/p/${projectId}/requests`;
  view.innerHTML = `<section class="page">
    ${projectHead(p, 'requests', '<button class="btn primary" data-new-request>+ New assignment</button>')}
    <div class="filters"><div class="seg small" role="group" aria-label="Filter">${[['active', 'Active'], ['closed', 'Closed']].map(([k, l]) => `<a href="${base}${k === 'active' ? '' : '?show=closed'}" data-link aria-selected="${k === show}">${l} <span>${counts[k]}</span></a>`).join('')}</div></div>
    ${shown.length ? `<div class="list">${shown.map((r) => {
      const subs = submissionsFor(r, p.members, videos);
      const done = subs.filter((s) => s.video).length;
      const mine = subs.find((s) => s.member.user_id === me);
      return `<a class="row request-row" href="${base}/${r.id}" data-link>
        <span class="row-main">
          <span class="row-title">${esc(r.title)}</span>
          <span class="row-meta"><span class="due ${dueClass(r)}">${esc(dueLabel(r.due_at))}</span> · ${r.everyone ? 'Everyone' : r.audience ? esc(r.audience) : `${subs.length} ${subs.length === 1 ? 'person' : 'people'}`}${r.repeat_weekly ? ' · weekly' : ''}</span>
          ${mine && show === 'active' ? `<span class="you-state narrow">You ${pill(mine.state)}</span>` : ''}
        </span>
        <span class="row-side">${mine && show === 'active' ? `<span class="you-state wide">You ${pill(mine.state)}</span>` : ''}<span class="meter" title="${done} of ${subs.length} submitted"><i style="width:${subs.length ? (done / subs.length) * 100 : 0}%"></i></span><small class="count-fig">${done}/${subs.length}</small><span class="chev">${ic('right', 'solo')}</span></span>
      </a>`;
    }).join('')}</div>`
      : empty('assignment', show === 'active' ? 'No open assignments' : 'No closed assignments', show === 'active' ? 'Ask people to send a video by a date — “Everyone send a run-through of the chorus by Friday 6pm.” You’ll see who has submitted at a glance.' : 'Assignments you close show up here.', show === 'active' ? `<button class="btn primary" data-new-request>+ New assignment</button>${samplePeek('requests')}` : '')}
  </section>`;
  $$('[data-new-request]').forEach((b) => b.addEventListener('click', () => newRequest(projectId)));
}

// ---------- New / edit ----------
export async function newRequest(projectId) {
  const [members, groups, practice, { data: videos }] = await Promise.all([
    loadMembers(projectId),
    loadGroups(projectId),
    practiceRefs(projectId),
    notChoreo(sb.from('videos').select(schema.requestTake ? 'id, title, takes(id, number)' : 'id, title')).eq('project_id', projectId).order('created_at', { ascending: false })
  ]);
  const me = ctx.state.session.user.id;
  // A reference can be one take ("Take 2: fix these and film it again"). A video with several takes lists them under
  // its name; picking the video itself means its latest take, as before.
  const refOptions = (videos || []).map((v) => {
    const ts = [...(v.takes || [])].sort((a, b) => a.number - b.number);
    if (ts.length < 2) return `<option value="${v.id}">${esc(v.title)}</option>`;
    return `<optgroup label="${esc(v.title)}"><option value="${v.id}">${esc(v.title)} · Latest take</option>${ts.map((t) => `<option value="${v.id}:${t.id}">${esc(v.title)} · ${`Take ${t.number}`}</option>`).join('')}</optgroup>`;
  }).join('');
  const el = document.createElement('dialog');
  el.className = 'dialog';
  const nextFri = new Date(); nextFri.setDate(nextFri.getDate() + ((5 - nextFri.getDay() + 7) % 7 || 7));
  el.innerHTML = `<form method="dialog" class="dialog-card request-form">
    <h2>New assignment</h2>
    <p>A video to send by a date. Everyone it’s for gets it in their Inbox.</p>
    <label class="field"><span>What do you need?</span><input name="title" maxlength="120" required placeholder="Chorus run-through, full out" /></label>
    <label class="field"><span>Brief <small>optional</small></span><textarea name="brief" rows="3" maxlength="4000" placeholder="Film from the front, full out, with the track. Watch the 5-6 arms."></textarea></label>
    <div class="date-row">
      <label class="field"><span>Due date <small>optional</small></span><input type="date" name="date" value="${nextFri.toISOString().slice(0, 10)}" /></label>
      <label class="field"><span>Time</span><input type="time" name="time" value="18:00" /></label>
    </div>
    <label class="check-row"><input type="checkbox" name="weekly" /> <span><b>Repeat every week</b><small>When it’s due, it closes and next week’s opens for the same people.</small></span></label>
    <div class="field"><span>Who it’s for</span><div class="choices ${groups.length ? 'three' : ''}">
      <label><input type="radio" name="who" value="all" checked /><b>Everyone</b><small>${members.length > 1 ? `All ${members.length - 1} others on the project` : 'Everyone who joins the project'}</small></label>
      ${groups.length ? '<label><input type="radio" name="who" value="groups" /><b>Groups</b><small>One or more groups</small></label>' : ''}
      <label><input type="radio" name="who" value="some" /><b>Choose people</b><small>Only the people you pick</small></label>
    </div></div>
    ${groups.length ? `<div class="pick-people" data-pick-groups hidden>${groups.map((g) => `<label><input type="checkbox" name="group" value="${g.id}" />${esc(g.name)} <small class="muted">${g.project_group_members.length}</small></label>`).join('')}</div>` : ''}
    <div class="pick-people" data-pick hidden>${members.filter((m) => m.user_id !== me).map((m) => `<label><input type="checkbox" name="person" value="${m.user_id}" />${avatar(m.name, m.user_id, 'xs')}${esc(m.name)}</label>`).join('') || '<p class="muted">Nobody else has joined yet. <button type="button" class="link-btn" data-invite-copy>Copy invite link</button></p>'}</div>
    ${members.length < 5 && !ctx.state.projects.find((p) => p.id === projectId)?.is_sample ? '<p class="fine left request-invite">Not everyone has joined yet? People who join later with the invite link get “Everyone” assignments too. <button type="button" class="link-btn" data-invite-copy>Copy invite link</button></p>' : ''}
    ${videos?.length || practice.length ? `<label class="field"><span>Reference <small>optional</small></span><select name="reference"><option value="">None</option>${practice.length ? `<optgroup label="Practice">${practice.map((o) => `<option value="${o.value}">${esc(o.label)}</option>`).join('')}</optgroup>` : ''}${practice.length && refOptions ? `<optgroup label="Videos">${refOptions.replace(/<\/?optgroup[^>]*>/g, '')}</optgroup>` : refOptions}</select></label>` : ''}
    <div class="dialog-actions"><button value="cancel" formnovalidate class="btn ghost">Cancel</button><button value="ok" class="btn primary">Assign</button></div>
  </form>`;
  document.body.append(el);
  el.querySelectorAll('[data-invite-copy]').forEach((b) => b.addEventListener('click', () => copyInvite(projectId, 'request')));
  const form = el.querySelector('form');
  form.querySelectorAll('[name=who]').forEach((r) => r.addEventListener('change', () => {
    const who = form.querySelector('[name=who]:checked').value;
    el.querySelector('[data-pick]').hidden = who !== 'some';
    const pg = el.querySelector('[data-pick-groups]');
    if (pg) pg.hidden = who !== 'groups';
  }));
  enterConfirms(el);
  el.showModal();
  form.elements.namedItem('title').focus();
  const values = await new Promise((resolve) => el.addEventListener('close', () => {
    const f = form.elements;
    resolve(el.returnValue === 'ok' ? {
      title: f.namedItem('title').value.trim(),
      brief: f.namedItem('brief').value,
      date: f.namedItem('date').value,
      time: f.namedItem('time').value || '23:59',
      who: form.querySelector('[name=who]:checked').value,
      people: $$('[name=person]:checked', form).map((x) => x.value),
      groups: $$('[name=group]:checked', form).map((x) => x.value),
      weekly: f.namedItem('weekly').checked,
      reference: f.namedItem('reference')?.value || null
    } : null);
    el.remove();
  }));
  if (!values?.title) return;
  if (values.who === 'some' && !values.people.length) return toast('Pick at least one person, or choose Everyone.', 'error');
  if (values.who === 'groups' && !values.groups.length) return toast('Pick at least one group.', 'error');
  if (values.weekly && !values.date) return toast('A weekly assignment needs a due date.', 'error');
  const due = values.date ? new Date(`${values.date}T${values.time}`).toISOString() : null;
  const ref = refFields(values.reference);
  const { data: rid, error } = await sb.rpc('create_request_v2', {
    p_project: projectId, p_title: values.title, p_brief: values.brief, p_due: due,
    p_assignees: values.who === 'some' ? values.people : [], p_groups: values.who === 'groups' ? values.groups : [],
    p_reference: ref.reference_video_id || null, p_repeat_weekly: values.weekly
  });
  if (error) return toast(friendlyError(error), 'error');
  // A take or a practice reference is set right after; the function only knows about videos.
  if (ref.reference_take_id || ref.reference_choreo || ref.reference_section_id) await sb.from('requests').update(ref).eq('id', rid);
  toast('Assignment sent.');
  ctx.navigate(`/app/p/${projectId}/requests/${rid}`);
}

// ---------- One request ----------
export async function renderRequest(projectId, requestId) {
  const { view, setCrumbs, navigate } = ctx;
  const me = ctx.state.session.user.id;
  // What the assignment points at (a reference video and its take, or a section) only needs the assignment itself:
  // it loads as soon as the assignments are in, alongside the members' names.
  const requestsQ = loadRequests(projectId);
  const refsQ = requestsQ.then(({ requests }) => {
    const found = requests.find((x) => x.id === requestId);
    if (!found) return null;
    const refQ = found.reference_video_id
      ? sb.from('videos').select('id, title').eq('id', found.reference_video_id).maybeSingle().then(async ({ data: reference }) => {
        // A reference take: open it on that take, with how much of its feedback is still open.
        const [refTake, refOpen] = reference && found.reference_take_id ? await Promise.all([
          sb.from('takes').select('number').eq('id', found.reference_take_id).maybeSingle().then((x) => x.data),
          sb.from('notes').select('id', { count: 'exact', head: true }).eq('take_id', found.reference_take_id).neq('status', 'resolved').then((x) => x.count || 0)
        ]) : [null, 0];
        return [reference, refTake, refOpen];
      })
      : [null, null, 0];
    // A practice reference: the choreo video, or one section of it, opened in Practice (migration 084).
    const sectionQ = schema.assignLoop && found.reference_section_id
      ? sb.from('count_sheet_rows').select('id, section, counts').eq('id', found.reference_section_id).maybeSingle().then((x) => x.data)
      : null;
    return Promise.all([refQ, sectionQ]);
  });
  refsQ.catch(() => {});
  const [p, { requests, videos }] = await Promise.all([loadProject(projectId), requestsQ]);
  const r = requests.find((x) => x.id === requestId);
  if (!r) throw new Unavailable('This assignment isn’t available', 'It may have been deleted, or it isn’t in this project.', [`/app/p/${projectId}/requests`, 'Back to Assignments']);
  setCrumbs([['Projects', '/app/projects'], [p.project.title, `/app/p/${projectId}`], ['Assignments', `/app/p/${projectId}/requests`], [r.title]]);
  const subs = submissionsFor(r, p.members, videos);
  const mine = subs.find((s) => s.member.user_id === me);
  const canManage = r.created_by === me || p.isOwner;
  const submitted = subs.filter((s) => s.video).length;
  const missing = subs.length - submitted;
  const ready = r.status === 'active' && subs.length && subs.every((s) => s.state === 'fixed');
  const author = p.members.find((m) => m.user_id === r.created_by)?.name || 'A former member';
  const [[reference, refTake, refOpen], section] = await refsQ;
  const refHref = reference ? `/app/p/${projectId}/v/${reference.id}${refTake ? `?take=${refTake.number}` : ''}` : '';
  const practiceRef = Boolean(section || (schema.assignLoop && r.reference_choreo));
  view.innerHTML = `<section class="page narrow-wide">
    <header class="page-head"><div>
      <p class="eyebrow">Assignment${r.status === 'closed' ? ' · Closed' : ''}</p>
      <h1>${esc(r.title)}</h1>
      <p class="muted sub"><span class="due ${dueClass(r)}">${esc(dueLabel(r.due_at))}</span> · for ${r.everyone ? 'everyone' : esc(r.audience || `${subs.length} ${subs.length === 1 ? 'person' : 'people'}`)}${r.repeat_weekly ? ` · <span class="tag">${ic('loop')}Repeats weekly</span>` : ''} · from ${esc(author)} · ${timeAgo(r.created_at)}</p>
    </div>
    <div class="head-actions">
      ${mine && r.status === 'active' ? `<button class="btn primary" data-submit>${mine.video ? `Upload Take ${(mine.latest?.number || 0) + 1}` : 'Submit your video'}</button>` : ''}
      ${canManage ? `<button class="btn ghost icon" data-manage aria-label="Assignment options" title="Assignment options">${ic('more', 'solo')}</button>` : ''}
    </div></header>
    ${ready ? '<div class="banner ok"><span>Everyone submitted and every note is fixed.</span><button class="btn small" data-close>Close assignment</button></div>' : ''}
    ${r.brief || reference || practiceRef ? `<section class="panel"><div class="panel-head"><div><h2>Brief</h2></div></div>
      ${r.brief ? `<p class="brief">${esc(r.brief)}</p>` : ''}
      ${practiceRef ? `<p class="brief-ref">Practice: <a class="link" href="/app/p/${projectId}/practice${section ? `?section=${section.id}` : ''}" data-link>${ic('loop')}<span>${section ? esc(sectionLabel(section)) : 'Choreo video'}</span></a></p>` : ''}
      ${reference ? `<p class="brief-ref">Reference: <a class="link" href="${refHref}" data-link>${ic('play')}<span>${esc(reference.title)}${refTake ? ` · ${`Take ${refTake.number}`}` : ''}</span></a></p>` : ''}
      ${refTake && refOpen ? `<p class="brief-ref muted">${`${refOpen} open ${refOpen === 1 ? 'note' : 'notes'} on this take`} · <a class="link" href="${refHref}" data-link>View</a></p>` : ''}
    </section>` : ''}
    <section class="panel">
      <div class="panel-head"><div><h2>Submissions</h2><p class="muted">${subs.length ? `${submitted} of ${subs.length} submitted${missing && r.status === 'active' ? ` · ${missing} still to go` : ''}` : r.everyone ? 'Nobody else has joined yet' : 'Nobody is assigned'}</p></div>
        ${canManage && missing && r.status === 'active' ? `<button class="btn small" data-remind ${r.last_reminded_at && Date.now() - new Date(r.last_reminded_at) < 36e5 ? 'disabled title="You can remind again an hour after the last reminder"' : ''}>Remind ${missing === 1 ? '1 person' : `${missing} people`}</button>` : ''}</div>
      <div class="progress"><i style="width:${subs.length ? (submitted / subs.length) * 100 : 0}%"></i></div>
      <div class="list flush">${subs.map((s) => `<${s.video ? `a href="/app/p/${projectId}/v/${s.video.id}" data-link` : 'div'} class="row">
        ${avatar(s.member.name, s.member.user_id, 'sm')}
        <span class="row-main"><span class="row-title">${esc(s.member.name)}${s.member.user_id === me ? ' <span class="tag">You</span>' : ''}</span>
          <span class="row-meta">${s.video ? `${esc(s.video.title)} · ${s.latest ? `Take ${s.latest.number} · ${timeAgo(s.latest.created_at)}` : 'no take yet'}` : 'Nothing yet'}</span>${s.latest?.message ? `<span class="row-quote">“${esc(s.latest.message)}”</span>` : ''}</span>
        <span class="row-side">${pill(s.state)}${s.video ? `<span class="chev">${ic('right', 'solo')}</span>` : ''}</span>
      </${s.video ? 'a' : 'div'}>`).join('') || (r.everyone
        // "For everyone" means everyone but whoever asked, including people who join later: say that, not "nobody".
        ? `<p class="panel-empty">This is for everyone on the project except you. Nobody else has joined yet; whoever joins is asked for this video.${canManage ? ' <button type="button" class="link" data-invite-req>Invite people</button>' : ''}</p>`
        : '<p class="panel-empty">Nobody is assigned. Edit the assignment to pick who it’s for.</p>')}</div>
    </section>
  </section>`;

  $('[data-submit]')?.addEventListener('click', () => createVideo(projectId, { request: { ...r, author_name: author } }));
  $('[data-close]')?.addEventListener('click', () => setStatus('closed'));
  $('[data-invite-req]')?.addEventListener('click', () => copyInvite(projectId, 'assignment'));
  $('[data-remind]')?.addEventListener('click', async () => {
    const { data: sent, error } = await sb.rpc('remind_request', { p_request: r.id });
    if (error) return toast(friendlyError(error), 'error');
    toast(sent ? `Reminded ${sent} ${sent === 1 ? 'person' : 'people'}.` : 'Nobody to remind — or they turned these off.');
    renderRequest(projectId, requestId);
  });
  // ⋯ on an assignment: a menu, so closing it is its own choice and not a side button of the edit form.
  $('[data-manage]')?.addEventListener('click', async (e) => {
    const choice = await actionSheet({ title: r.title, anchor: e.currentTarget, actions: [
      { value: 'edit', icon: 'pen', label: 'Edit assignment' },
      ...(schema.assignLoop ? [{ value: 'who', icon: 'people', label: 'Change who it’s for' }] : []),
      r.status === 'active'
        ? { value: 'close', icon: 'check', label: 'Close assignment', hint: 'Submissions stay in Videos' }
        : { value: 'reopen', icon: 'loop', label: 'Reopen assignment' },
      // Deleting is offered once it's closed, to keep it out of the way.
      ...(r.status === 'closed' ? [{ value: 'delete', icon: 'trash', label: 'Delete assignment', danger: true }] : [])
    ] });
    if (choice === 'delete') {
      const ok = await dialog({ title: 'Delete this assignment?', body: 'Submitted videos and their notes stay in the project. Assignments don’t go to the Trash, so this can’t be undone.', confirm: 'Delete', danger: true });
      if (!ok) return;
      const { error } = await sb.from('requests').delete().eq('id', r.id);
      if (error) return toast(friendlyError(error), 'error');
      toast('Assignment deleted.');
      return navigate(`/app/p/${projectId}/requests?show=closed`, { replace: true });
    }
    if (choice === 'close') {
      if (r.repeat_weekly) await sb.from('requests').update({ repeat_weekly: false }).eq('id', r.id);
      return setStatus('closed');
    }
    if (choice === 'reopen') return setStatus('active');
    if (choice === 'who') {
      const others = p.members.filter((m) => m.user_id !== r.created_by);
      const now = (r.request_assignees || []).map((a) => a.user_id);
      const picked = await dialog({
        title: 'Who it’s for',
        fields: [
          { name: 'everyone', type: 'check', label: 'Everyone', value: r.everyone, hint: 'Everyone on the project, including people who join later' },
          { name: 'people', type: 'pick', label: 'Or only these people', values: r.everyone ? [] : now, options: others.map((m) => ({ value: m.user_id, label: m.name, html: avatar(m.name, m.user_id, 'xs') })), hint: 'Used when Everyone is off. People you add get it in their Inbox.' }
        ],
        confirm: 'Save'
      });
      if (!picked) return;
      if (!picked.everyone && !picked.people.length) return toast('Pick at least one person, or choose Everyone.', 'error');
      const { data: added, error } = await sb.rpc('set_request_assignees', { p_request: r.id, p_everyone: picked.everyone, p_people: picked.everyone ? [] : picked.people });
      if (error) return toast(friendlyError(error), 'error');
      toast(added ? `Saved. ${added === 1 ? '1 person' : `${added} people`} added.` : 'Saved.');
      return renderRequest(projectId, requestId);
    }
    if (choice !== 'edit') return;
    const local = r.due_at ? new Date(new Date(r.due_at).getTime() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : '';
    const [{ data: vids }, practice] = await Promise.all([
      notChoreo(sb.from('videos').select(schema.requestTake ? 'id, title, takes(id, number)' : 'id, title')).eq('project_id', projectId).order('created_at', { ascending: false }),
      practiceRefs(projectId)
    ]);
    const refs = [...practice.map((o) => ({ ...o, label: `Practice · ${o.label}` })), ...refChoices(vids)];
    const current = section ? `section:${section.id}` : practiceRef ? 'choreo' : r.reference_video_id ? (r.reference_take_id ? `${r.reference_video_id}:${r.reference_take_id}` : r.reference_video_id) : '';
    // A reference that's gone from the list (deleted since) stays as it was unless it's changed.
    if (current && !refs.some((o) => o.value === current)) refs.push({ value: current, label: reference ? `${reference.title}${refTake ? ` · Take ${refTake.number}` : ''}` : 'Current reference' });
    const values = await dialog({
      title: 'Edit assignment',
      fields: [
        { name: 'title', label: 'What do you need?', value: r.title, required: true },
        { name: 'brief', label: 'Brief', type: 'textarea', rows: 3, max: 4000, value: r.brief || '', placeholder: 'Film from the front, full out, with the track. Watch the 5-6 arms.' },
        { name: 'due', label: 'Due', type: 'datetime-local', value: local, hint: 'Leave empty for no due date' },
        ...(refs.length ? [{ name: 'reference', label: 'Reference', type: 'select', value: current, options: [{ value: '', label: 'None' }, ...refs] }] : [])
      ],
      confirm: 'Save'
    });
    if (!values) return;
    const { error } = await sb.from('requests').update({
      title: values.title, brief: values.brief || null, due_at: values.due ? new Date(values.due).toISOString() : null,
      ...(refs.length ? refFields(values.reference) : {})
    }).eq('id', r.id);
    if (error) return toast(friendlyError(error), 'error');
    renderRequest(projectId, requestId);
  });

  async function setStatus(status) {
    const { error } = await sb.from('requests').update({ status, closed_at: status === 'closed' ? new Date().toISOString() : null }).eq('id', r.id);
    if (error) return toast(friendlyError(error), 'error');
    toast(status === 'closed' ? 'Assignment closed. Submissions stay in Videos.' : 'Assignment reopened.');
    renderRequest(projectId, requestId);
  }
}

// What a reference choice means for the row: a video (or one of its takes), the choreo video, or a practice section.
function refFields(value) {
  const v = value || '';
  const out = { reference_video_id: null };
  if (schema.requestTake) out.reference_take_id = null;
  if (schema.assignLoop) Object.assign(out, { reference_choreo: v === 'choreo', reference_section_id: v.startsWith('section:') ? v.slice(8) : null });
  if (v && v !== 'choreo' && !v.startsWith('section:')) {
    const [video, take] = v.split(':');
    out.reference_video_id = video;
    if (schema.requestTake) out.reference_take_id = take || null;
  }
  return out;
}

const sectionLabel = (s) => (s.counts ? `${s.section} · ${s.counts}` : s.section);

// The choreo video and its sections, to practice before filming (migration 084). Empty without a choreo video.
async function practiceRefs(projectId) {
  if (!schema.assignLoop || !schema.choreo) return [];
  const [{ data: project }, { data: rows }] = await Promise.all([
    sb.from('projects').select('choreo_video_id, choreo_youtube, choreo_title').eq('id', projectId).maybeSingle(),
    sb.from('count_sheet_rows').select('id, section, counts, position').eq('project_id', projectId).order('position')
  ]);
  if (!project?.choreo_video_id && !project?.choreo_youtube) return [];
  return [{ value: 'choreo', label: 'Choreo video' }, ...(rows || []).filter((s) => s.section).map((s) => ({ value: `section:${s.id}`, label: sectionLabel(s) }))];
}

// Videos to point at, for the edit form: a video with several takes lists each one under it.
function refChoices(videos) {
  return (videos || []).flatMap((v) => {
    const ts = [...(v.takes || [])].sort((a, b) => a.number - b.number);
    return ts.length < 2 ? [{ value: v.id, label: v.title }] : [{ value: v.id, label: `${v.title} · Latest take` }, ...ts.map((t) => ({ value: `${v.id}:${t.id}`, label: `${v.title} · Take ${t.number}` }))];
  });
}

// Requests waiting on you across every project (Home, Review queue).
export async function myOpenRequests() {
  const me = ctx.state.session.user.id;
  const [{ data: requests }, { data: assigned }, { data: mineVideos }] = await Promise.all([
    noSample(sb.from('requests').select('id, project_id, title, due_at, everyone, status, created_by, projects(title)')).eq('status', 'active').order('due_at', { ascending: true, nullsFirst: false }).limit(200),
    sb.from('request_assignees').select('request_id').eq('user_id', me),
    sb.from('videos').select('request_id').eq('created_by', me).not('request_id', 'is', null)
  ]);
  const mineIds = new Set((assigned || []).map((a) => a.request_id));
  const done = new Set((mineVideos || []).map((v) => v.request_id));
  return (requests || []).filter((r) => (r.everyone || mineIds.has(r.id)) && !done.has(r.id) && r.created_by !== me);
}

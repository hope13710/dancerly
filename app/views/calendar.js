// Calendar: rehearsals, shows, and assignment due dates — per project, or across all of them.
// Month grid on wide screens, an agenda list on phones (or when chosen).
import { sb, $, $$, esc, toast, friendlyError, dialog, schema, enterConfirms } from '../client.js';
import { ctx } from '../ctx.js';
import { samplePeek, track } from '../onboarding.js';
import { loadProject, projectHead } from './project.js';
import { subscribeCalendar } from './share.js';
import { kindLabel, kindClass, realProjects, daysUntil, daysLabel } from './shared.js';
import { ic } from '../icons.js';

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const timeOf = (d) => d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

async function loadItems(projectIds, from, to) {
  const [{ data: events, error }, { data: requests, error: rErr }] = await Promise.all([
    sb.from('project_events').select('id, project_id, title, kind, starts_at, ends_at, location, details, created_by, projects!project_events_project_id_fkey(title)').in('project_id', projectIds).gte('starts_at', from.toISOString()).lt('starts_at', to.toISOString()).order('starts_at'),
    sb.from('requests').select('id, project_id, title, due_at, status, projects(title)').in('project_id', projectIds).not('due_at', 'is', null).gte('due_at', from.toISOString()).lt('due_at', to.toISOString())
  ]);
  if (error || rErr) throw error || rErr;
  return [
    ...events.map((e) => ({ type: 'event', kind: e.kind, at: new Date(e.starts_at), end: e.ends_at ? new Date(e.ends_at) : null, title: e.title, project_id: e.project_id, project: e.projects?.title || '', raw: e })),
    ...requests.map((r) => ({ type: 'due', kind: 'due', at: new Date(r.due_at), end: null, title: r.title, project_id: r.project_id, project: r.projects?.title || '', closed: r.status === 'closed', raw: r }))
  ].sort((a, b) => a.at - b.at);
}

export async function renderCalendar(projectId = null) {
  const { view, setCrumbs, state, navigate } = ctx;
  const params = new URLSearchParams(location.search);
  const phone = matchMedia('(max-width: 700px)').matches;
  const mode = params.get('view') === 'agenda' || (phone && params.get('view') !== 'month') ? 'agenda' : 'month';
  const now = new Date();
  const [y, m] = (params.get('m') || `${now.getFullYear()}-${now.getMonth() + 1}`).split('-').map(Number);
  const month = new Date(y, m - 1, 1);
  // Month: the weeks covering it (Mon–Sun). Agenda: today through 60 days out.
  const gridStart = new Date(month); gridStart.setDate(1 - ((month.getDay() + 6) % 7));
  const gridEnd = new Date(gridStart); gridEnd.setDate(gridStart.getDate() + 42);
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const agendaEnd = new Date(today); agendaEnd.setDate(today.getDate() + 60);
  const range = mode === 'month' ? [gridStart, gridEnd] : [today, agendaEnd];
  // One project's calendar already knows which project: its items load alongside the project.
  const itemsEarly = projectId ? loadItems([projectId], ...range) : null;
  itemsEarly?.catch(() => {});
  const p = projectId ? await loadProject(projectId) : null;
  await state.projectsReady;
  const projectIds = projectId ? [projectId] : realProjects().map((x) => x.id);
  setCrumbs(projectId ? [['Projects', '/app/projects'], [p.project.title, `/app/p/${projectId}`], ['Calendar']] : [['Calendar']]);
  const base = projectId ? `/app/p/${projectId}/calendar` : '/app/calendar';
  const link = (changes) => `${base}?${new URLSearchParams({ view: mode, m: `${month.getFullYear()}-${month.getMonth() + 1}`, ...changes })}`;
  const shift = (n) => { const d = new Date(month.getFullYear(), month.getMonth() + n, 1); return `${d.getFullYear()}-${d.getMonth() + 1}`; };

  const items = itemsEarly ? await itemsEarly : projectIds.length ? await loadItems(projectIds, ...range) : [];
  const byDay = new Map();
  for (const it of items) { const k = dayKey(it.at); if (!byDay.has(k)) byDay.set(k, []); byDay.get(k).push(it); }

  const chip = (it, i) => `<button class="cal-item ${kindClass(it.kind)} ${it.closed ? 'closed' : ''}" data-item="${i}" title="${esc(it.title)}">${it.type === 'due' ? 'Due · ' : `${timeOf(it.at)} `}${esc(it.title)}</button>`;
  const head = `${projectId ? projectHead(p, 'calendar', '<button class="btn primary" data-new-event>+ Add event</button>') : `<header class="page-head"><div><h1>Calendar</h1><p class="muted sub">Rehearsals, shows, and assignment due dates across your projects.</p></div><div class="head-actions"><button class="btn primary" data-new-event>+ Add event</button></div></header>`}`;
  const toolbar = `<div class="cal-toolbar">
    ${mode === 'month' ? `<div class="cal-nav"><a class="btn small ghost icon" href="${link({ m: shift(-1) })}" data-link aria-label="Previous month">‹</a><div class="cal-title-wrap"><h2><button type="button" class="cal-title" data-cal-pick aria-haspopup="dialog" aria-expanded="false" title="Pick a month">${month.toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}${ic('down', 'after')}</button></h2><div class="cal-picker" data-cal-picker role="dialog" aria-label="Pick a month" hidden></div></div><a class="btn small ghost icon" href="${link({ m: shift(1) })}" data-link aria-label="Next month">›</a><a class="btn small" href="${link({ m: `${now.getFullYear()}-${now.getMonth() + 1}` })}" data-link>Today</a></div>` : '<h2>Next 60 days</h2>'}
    <div class="cal-right"><div class="seg small" role="group" aria-label="View"><a href="${link({ view: 'month' })}" data-link aria-selected="${mode === 'month'}">Month</a><a href="${link({ view: 'agenda' })}" data-link aria-selected="${mode === 'agenda'}">Agenda</a></div>
      <details class="menu-more cal-sync"><summary class="btn small ghost">Sync${ic('down', 'after')}</summary><div class="tabs-more-menu" role="menu"><button type="button" role="menuitem" data-subscribe>Subscribe in Google, Apple, or Outlook</button><button type="button" role="menuitem" data-ics>Download as .ics file</button></div></details></div>
  </div>
  <div class="cal-legend"><span class="k-rehearsal">Rehearsal</span><span class="k-show">Show</span><span class="k-other">Other</span>${[...new Set(items.filter((it) => it.type === 'event' && !['rehearsal', 'show', 'other'].includes(it.kind)).map((it) => it.kind))].map((k) => `<span class="${kindClass(k)}">${esc(k)}</span>`).join('')}<span class="k-due">Assignment due</span></div>`;

  let body;
  if (mode === 'month') {
    const cells = Array.from({ length: 42 }, (_, i) => { const d = new Date(gridStart); d.setDate(gridStart.getDate() + i); return d; });
    body = `<div class="cal-grid" role="grid">
      ${['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => `<div class="cal-dow">${d}</div>`).join('')}
      ${cells.map((d) => {
        const list = byDay.get(dayKey(d)) || [];
        return `<div class="cal-cell ${d.getMonth() !== month.getMonth() ? 'other' : ''} ${dayKey(d) === dayKey(today) ? 'today' : ''}" role="gridcell" data-day="${dayKey(d)}">
          <span class="cal-date">${d.getDate()}</span>
          ${list.slice(0, 3).map((it) => chip(it, items.indexOf(it))).join('')}${list.length > 3 ? `<button class="cal-more" data-day-more="${dayKey(d)}">+${list.length - 3} more</button>` : ''}
        </div>`;
      }).join('')}
    </div>`;
  } else {
    body = byDay.size ? `<div class="agenda">${[...byDay].map(([k, list]) => {
      const d = new Date(`${k}T00:00`);
      return `<section class="agenda-day ${k === dayKey(today) ? 'today' : ''}"><h3><b>${d.toLocaleDateString('en-US', { weekday: 'short' })}</b> ${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}</h3>
        <div class="list">${list.map((it) => `<button class="row agenda-item" data-item="${items.indexOf(it)}">
          <span class="cal-dot ${kindClass(it.kind)}"></span>
          <span class="row-main"><span class="row-title">${it.type === 'due' ? 'Due: ' : ''}${esc(it.title)}</span><span class="row-meta">${it.type === 'due' ? timeOf(it.at) : `${timeOf(it.at)}${it.end ? `–${timeOf(it.end)}` : ''}`}${it.raw.location ? ` · ${esc(it.raw.location)}` : ''}${projectId ? '' : ` · ${esc(it.project)}`}</span></span>
          <span class="row-side"><span class="pill ${it.kind === 'due' ? (it.closed ? '' : 'warn') : it.kind === 'show' ? 'info' : ''}">${esc(kindLabel(it.kind))}</span></span>
        </button>`).join('')}</div></section>`;
    }).join('')}</div>` : `<div class="empty"><div class="empty-icon">${ic('calendar', 'solo')}</div><h2>Nothing in the next 60 days</h2><p>Add your rehearsals and shows. Assignment due dates show up here on their own.</p><button class="btn primary" data-new-event>+ Add event</button>${samplePeek('calendar')}</div>`;
  }

  // An empty month shows a way to see a filled one (the agenda's empty state has its own).
  view.innerHTML = `<section class="page">${head}${toolbar}${mode === 'month' && !items.length ? samplePeek('calendar') : ''}${body}</section>`;

  $$('[data-new-event]').forEach((b) => b.addEventListener('click', () => editEvent({ projectId, date: null })));
  if (mode === 'month') wireMonthPicker();
  $$('[data-item]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); openItem(items[Number(b.dataset.item)]); }));
  $$('[data-day-more]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); navigate(link({ view: 'agenda' })); }));
  // Click an empty part of a day to add an event on that day.
  $$('[data-day]').forEach((cell) => cell.addEventListener('click', () => editEvent({ projectId, date: cell.dataset.day })));
  // Picking from the Sync menu closes it.
  $$('.cal-sync [role=menuitem]').forEach((b) => b.addEventListener('click', () => { b.closest('details').open = false; }));
  $('[data-subscribe]').addEventListener('click', subscribeCalendar);
  $('[data-ics]').addEventListener('click', () => exportIcs(items, projectId ? p.project.title : 'dancerly'));

  // Jump to any month: tap the title for the months of a year, the year for a range of years, and back down.
  // Arrow keys move around the grid, Enter picks, Escape goes back up a level (or closes).
  function wireMonthPicker() {
    const btn = $('[data-cal-pick]');
    const box = $('[data-cal-picker]');
    const thisYear = now.getFullYear();
    let level = 'months';
    let year = month.getFullYear();
    const fmtMonth = (i) => new Date(2000, i, 1).toLocaleDateString('en-US', { month: 'short' });
    const fmtYear = (n) => new Date(n, 0, 1).toLocaleDateString('en-US', { year: 'numeric' });
    const decade = (n) => Math.floor(n / 10) * 10; // years show a decade, with the year either side of it
    const paint = () => {
      if (level === 'months') {
        box.innerHTML = `<div class="cp-head"><button type="button" class="icon-btn" data-cp-step="-1" aria-label="Previous year">${ic('back', 'solo')}</button><button type="button" class="cp-up" data-cp-up aria-label="Pick a year">${fmtYear(year)}${ic('down', 'after')}</button><button type="button" class="icon-btn" data-cp-step="1" aria-label="Next year">${ic('right', 'solo')}</button></div>
          <div class="cp-grid">${Array.from({ length: 12 }, (_, i) => `<button type="button" class="cp-cell${year === month.getFullYear() && i === month.getMonth() ? ' on' : ''}${year === thisYear && i === now.getMonth() ? ' now' : ''}" data-cp-month="${i}">${fmtMonth(i)}</button>`).join('')}</div>`;
      } else {
        const start = decade(year);
        box.innerHTML = `<div class="cp-head"><button type="button" class="icon-btn" data-cp-step="-1" aria-label="Earlier years">${ic('back', 'solo')}</button><span class="cp-range">${fmtYear(start)} – ${fmtYear(start + 9)}</span><button type="button" class="icon-btn" data-cp-step="1" aria-label="Later years">${ic('right', 'solo')}</button></div>
          <div class="cp-grid">${Array.from({ length: 12 }, (_, i) => start - 1 + i).map((n) => `<button type="button" class="cp-cell${n < start || n > start + 9 ? ' out' : ''}${n === month.getFullYear() ? ' on' : ''}${n === thisYear ? ' now' : ''}" data-cp-year="${n}">${fmtYear(n)}</button>`).join('')}</div>`;
      }
    };
    const focusCell = () => (box.querySelector('.cp-cell.on') || box.querySelector('.cp-cell.now') || box.querySelector('.cp-cell'))?.focus();
    const open = () => { level = 'months'; year = month.getFullYear(); paint(); box.hidden = false; btn.setAttribute('aria-expanded', 'true'); focusCell(); track('calendar_month_picker', {}); };
    const close = (refocus) => { if (box.hidden) return; box.hidden = true; btn.setAttribute('aria-expanded', 'false'); if (refocus) btn.focus(); };
    btn.addEventListener('click', (e) => { e.stopPropagation(); if (box.hidden) open(); else close(false); });
    box.addEventListener('click', (e) => {
      e.stopPropagation();
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.cpStep) { year += Number(t.dataset.cpStep) * (level === 'months' ? 1 : 10); paint(); return; }
      if (t.hasAttribute('data-cp-up')) { level = 'years'; paint(); focusCell(); return; }
      if (t.dataset.cpYear) { year = Number(t.dataset.cpYear); level = 'months'; paint(); focusCell(); return; }
      if (t.dataset.cpMonth) { close(false); navigate(link({ m: `${year}-${Number(t.dataset.cpMonth) + 1}` })); }
    });
    box.addEventListener('keydown', (e) => {
      const cells = $$('.cp-cell', box);
      const i = cells.indexOf(document.activeElement);
      const move = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -3, ArrowDown: 3 }[e.key];
      if (move && i >= 0) { e.preventDefault(); cells[Math.max(0, Math.min(cells.length - 1, i + move))].focus(); }
      else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (level === 'years') { level = 'months'; paint(); focusCell(); } else close(true); }
    });
    const outside = (e) => { if (!box.isConnected) return document.removeEventListener('click', outside); if (!box.hidden && !e.target.closest('.cal-title-wrap')) close(false); };
    document.addEventListener('click', outside);
  }

  function openItem(it) {
    if (it.type === 'due') return navigate(`/app/p/${it.project_id}/requests/${it.raw.id}`);
    showEvent(it.raw, () => renderCalendar(projectId), projectId);
  }
}

// One event: when and where, a way to its project, and (for the project's owner) making it the goal.
// projectId: set when shown inside that project, so the project line is left out.
export async function showEvent(e, refresh, projectId) {
  const me = ctx.state.session.user.id;
  const project = ctx.state.projects.find((p) => p.id === e.project_id);
  const start = new Date(e.starts_at);
  const when = `${start.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })} · ${timeOf(start)}${e.ends_at ? `–${timeOf(new Date(e.ends_at))}` : ''}`;
  const upcoming = daysUntil(e.starts_at) >= 0;
  const [{ data: proj }, { data: mine }] = await Promise.all([
    schema.goal ? sb.from('projects').select('target_event_id').eq('id', e.project_id).maybeSingle() : { data: null },
    sb.from('project_members').select('role').eq('project_id', e.project_id).eq('user_id', me).maybeSingle()
  ]);
  const isGoal = proj?.target_event_id === e.id;
  const canGoal = schema.goal && mine?.role === 'owner' && (upcoming || isGoal);
  const goalLine = isGoal
    ? `<p class="event-goal"><span class="pill info">${ic('flag')}Project goal</span> ${upcoming ? daysLabel(daysUntil(e.starts_at)) : ''}${canGoal ? ' <button value="ungoal" class="text-btn">Remove as goal</button>' : ''}</p>`
    : canGoal ? `<p class="event-goal"><button value="goal" class="text-btn">${ic('flag')}Set as project goal</button> <small class="muted">Shows a countdown on every page of the project.</small></p>` : '';
  const choice = await dialog({
    title: e.title,
    body: `<span class="pill ${e.kind === 'show' ? 'info' : ''}">${esc(kindLabel(e.kind))}</span> ${esc(when)}${e.location ? `<br>${esc(e.location)}` : ''}${e.details ? `<br><br>${esc(e.details)}` : ''}
      ${projectId ? '' : `<br><br><a class="link" href="/app/p/${e.project_id}/overview" data-link>${esc(project?.title || 'Open project')}${ic('right', 'after')}</a>`}${goalLine}`,
    confirm: e.created_by === me ? 'Edit' : 'Close',
    extra: e.created_by === me ? 'Delete' : null
  });
  if (choice?.action === 'goal' || choice?.action === 'ungoal') {
    const { error } = await sb.from('projects').update({ target_event_id: choice.action === 'goal' ? e.id : null }).eq('id', e.project_id);
    if (error) return toast(friendlyError(error), 'error');
    toast(choice.action === 'goal' ? 'Set as the project goal.' : 'Goal removed.');
    return refresh();
  }
  if (!choice || choice.action || e.created_by !== me) return;
  if (choice.extra) {
    const sure = await dialog({ title: 'Delete this event?', body: 'It’s removed from everyone’s calendar. Events don’t go to the Trash, so this can’t be undone.', confirm: 'Delete', danger: true });
    if (!sure) return;
    const { error } = await sb.from('project_events').delete().eq('id', e.id);
    if (error) return toast(friendlyError(error), 'error');
    return refresh();
  }
  editEvent({ projectId: e.project_id, event: e, refresh });
}

// Add or edit an event. date: "YYYY-MM-DD" to prefill.
export async function editEvent({ projectId = null, date = null, event = null, refresh = null }) {
  // The sample's events are edited inside the sample; the picker offers only real projects.
  const projects = projectId || event ? ctx.state.projects : realProjects();
  // No project yet: say why, then open "New project" right away (the same as Invite and New assignment do).
  if (!projects.length) { toast('Events belong to a project. Create one first.'); return ctx.startAction('project'); }
  const local = (iso) => { const d = new Date(iso); return { date: dayKey(d), time: `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }; };
  const s = event ? local(event.starts_at) : { date: date || dayKey(new Date()), time: '18:00' };
  const e2 = event?.ends_at ? local(event.ends_at) : { time: event ? '' : '20:00' };
  // Built-in types first, then the ones your teams already use.
  const { data: used } = await sb.from('project_events').select('kind').in('project_id', projects.map((p) => p.id)).order('created_at', { ascending: false }).limit(300);
  const kinds = [...new Set(['rehearsal', 'show', 'other', ...(used || []).map((u) => u.kind), ...(event ? [event.kind] : [])])];
  // Which project it's in: picked when adding from the calendar, and shown (and changeable) when editing,
  // so an event can move to the right project. Not from inside one project's calendar when adding.
  const pickable = event ? projects.filter((p) => !p.is_sample || p.id === event.project_id) : projectId ? [] : projects;
  const el = document.createElement('dialog');
  el.className = 'dialog';
  el.innerHTML = `<form method="dialog" class="dialog-card">
    <h2>${event ? 'Edit event' : 'Add event'}</h2>
    ${pickable.length > 1 ? `<label class="field"><span>Project</span><select name="project">${pickable.map((p) => `<option value="${p.id}" ${p.id === (event?.project_id || projectId) ? 'selected' : ''}>${esc(p.title)}</option>`).join('')}</select></label>` : ''}
    <label class="field"><span>Title</span><input name="title" maxlength="120" required value="${esc(event?.title || '')}" placeholder="Full rehearsal" /></label>
    <label class="field"><span>Type</span><select name="kind" data-kind>${kinds.map((k) => `<option value="${esc(k)}" ${(event?.kind || 'rehearsal') === k ? 'selected' : ''}>${esc(kindLabel(k))}</option>`).join('')}<option value="__new">New type…</option></select></label>
    <label class="field" data-new-kind hidden><span>New type</span><input name="newKind" maxlength="30" placeholder="Class, Workshop, Filming…" /></label>
    <div class="date-row three">
      <label class="field"><span>Date</span><input type="date" name="date" required value="${s.date}" /></label>
      <label class="field"><span>Starts</span><input type="time" name="start" required value="${s.time}" /></label>
      <label class="field"><span>Ends <small>optional</small></span><input type="time" name="end" value="${e2.time}" /></label>
    </div>
    <label class="field"><span>Where <small>optional</small></span><input name="location" maxlength="200" value="${esc(event?.location || '')}" placeholder="Studio B" /></label>
    <label class="field"><span>Notes <small>optional</small></span><textarea name="details" rows="2" maxlength="2000">${esc(event?.details || '')}</textarea></label>
    <div class="dialog-actions"><button value="cancel" formnovalidate class="btn ghost">Cancel</button><button value="ok" class="btn primary">${event ? 'Save' : 'Add event'}</button></div>
  </form>`;
  document.body.append(el);
  enterConfirms(el);
  el.showModal();
  const f = el.querySelector('form').elements;
  const kindSelect = el.querySelector('[data-kind]');
  kindSelect.addEventListener('change', () => {
    const custom = kindSelect.value === '__new';
    el.querySelector('[data-new-kind]').hidden = !custom;
    f.namedItem('newKind').required = custom;
    if (custom) f.namedItem('newKind').focus();
  });
  const values = await new Promise((resolve) => el.addEventListener('close', () => {
    resolve(el.returnValue === 'ok' ? {
      project: f.namedItem('project')?.value || projectId || event?.project_id || projects[0].id,
      title: f.namedItem('title').value.trim(), kind: f.namedItem('kind').value === '__new' ? f.namedItem('newKind').value.trim().slice(0, 30) : f.namedItem('kind').value, date: f.namedItem('date').value,
      start: f.namedItem('start').value, end: f.namedItem('end').value, location: f.namedItem('location').value.trim(), details: f.namedItem('details').value.trim()
    } : null);
    el.remove();
  }));
  if (!values?.title) return;
  if (!values.kind) values.kind = 'other';
  const starts = new Date(`${values.date}T${values.start}`);
  let ends = values.end ? new Date(`${values.date}T${values.end}`) : null;
  if (ends && ends < starts) ends = new Date(ends.getTime() + 864e5); // ends after midnight
  const row = { title: values.title, kind: values.kind, starts_at: starts.toISOString(), ends_at: ends?.toISOString() || null, location: values.location || null, details: values.details || null };
  const moved = event && values.project && values.project !== event.project_id;
  const { error } = event
    ? await sb.from('project_events').update(moved ? { ...row, project_id: values.project } : row).eq('id', event.id)
    : await sb.from('project_events').insert({ ...row, project_id: values.project });
  if (error) return toast(friendlyError(error), 'error');
  toast(moved ? `Event moved to ${ctx.state.projects.find((p) => p.id === values.project)?.title || 'the other project'}.` : event ? 'Event updated.' : 'Event added.');
  if (refresh) refresh(); else ctx.route();
}

// A standard calendar file, so people can add the schedule to Google/Apple/Outlook calendars.
function exportIcs(items, name) {
  const stamp = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const text = (t) => String(t || '').replace(/[\\;,]/g, (c) => `\\${c}`).replace(/\n/g, '\\n');
  const upcoming = items.filter((it) => it.at >= new Date(Date.now() - 864e5) && !it.closed);
  if (!upcoming.length) return toast('Nothing upcoming to export in this view.');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//dancerly//Calendar//EN', `X-WR-CALNAME:${text(name)}`];
  for (const it of upcoming) {
    const end = it.end || new Date(it.at.getTime() + (it.type === 'due' ? 15 : 60) * 6e4);
    lines.push('BEGIN:VEVENT', `UID:${it.type}-${it.raw.id}@looproom`, `DTSTAMP:${stamp(new Date())}`, `DTSTART:${stamp(it.at)}`, `DTEND:${stamp(end)}`,
      `SUMMARY:${text(it.type === 'due' ? `Due: ${it.title}` : it.title)}`, ...(it.raw.location ? [`LOCATION:${text(it.raw.location)}`] : []),
      `DESCRIPTION:${text(`${it.project}${it.raw.details ? `\n${it.raw.details}` : ''}`)}`, 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([lines.join('\r\n')], { type: 'text/calendar' }));
  a.download = `${name.replace(/[^\w-]+/g, '-').toLowerCase() || 'looproom'}.ics`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

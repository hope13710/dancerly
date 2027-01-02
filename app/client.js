import { createClient } from './vendor/supabase-js-2.45.4.js';
import { ic } from './icons.js';

// Public values: the publishable key only works together with row level security in the database.
export const SUPABASE_URL = 'https://egkwjdwfzuslyrhuzkmq.supabase.co';
export const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_tPZZPnIucN4L1EAwXam_uA_3m7tNshc';

export const sb = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});

// Turn on after enabling the Google provider in Supabase (Authentication → Sign In / Providers).
export const GOOGLE_ENABLED = true;
export const GOOGLE_G = '<svg class="g" viewBox="0 0 48 48" width="18" height="18" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.3l7.9 6.1C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.5 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.7c-.6 2.9-2.2 5.4-4.7 7.1l7.6 5.9c4.4-4.1 6.9-10.1 6.9-17.5z"/><path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.1C1 16.6 0 20.2 0 24s1 7.4 2.7 10.7l7.9-6.1z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.6-5.9c-2.1 1.4-4.9 2.3-8.3 2.3-6.2 0-11.5-4.1-13.4-9.9l-7.9 6.1C6.6 42.6 14.6 48 24 48z"/></svg>';

// Columns added for first-run guidance (migration 018). Until the database has them, queries leave them out
// and the guidance stays off, so the rest of the app keeps working.
// Same for take alignment (migration 019).
// And which take a count sheet reference came from (migration 020).
export const schema = { firstRun: true, align: true, sheetTake: true };
const missing = (error) => Boolean(error && /42703|does not exist/i.test(`${error.code} ${error.message}`));
export async function detectSchema() {
  const signedIn = Boolean((await sb.auth.getSession()).data.session);
  const [a, b, c, d, e, f, g, h, i, j, k, l, m, n, o, q, u, w, x, y, z, mu, pm, rr, al, fp, fm] = await Promise.all([
    sb.from('projects').select('is_sample').limit(1),
    sb.from('takes').select('align').limit(1),
    sb.from('count_sheet_rows').select('take_id').limit(1),
    sb.from('projects').select('target_event_id').limit(1),
    sb.from('videos').select('deleted_at').limit(1),
    sb.from('projects').select('deleted_at').limit(1),
    sb.from('projects').select('allow_share_cards').limit(1),
    sb.from('join_requests').select('id').limit(1),
    sb.from('notes').select('category').limit(1),
    sb.from('recaps').select('team').limit(1),
    sb.from('projects').select('choreo_youtube').limit(1),
    sb.from('videos').select('kind').limit(1),
    sb.from('count_sheet_rows').select('t_end').limit(1),
    sb.from('practice_shares').select('token').limit(1),
    sb.from('projects').select('members_share_links').limit(1),
    sb.from('take_choreo_align').select('take_id').limit(1),
    sb.from('projects').select('choreo_bpm').limit(1),
    sb.from('count_sheet_rows').select('assignees').limit(1),
    sb.from('notes').select('edited_at').limit(1),
    sb.from('requests').select('reference_take_id').limit(1),
    // A function that exists answers "not found" for a made-up id; a missing one is PGRST202.
    // Signed out (a shared link, the login page) they'd only answer 401, so they're skipped: those are signed-in features.
    signedIn ? sb.rpc('delete_choreo_video', { p_video: '00000000-0000-0000-0000-000000000000' }) : { error: null },
    signedIn ? sb.rpc('set_project_music', { p_project: '00000000-0000-0000-0000-000000000000', p_title: null, p_url: null }) : { error: null },
    signedIn ? sb.rpc('notify_page_mentions', { p_page: '00000000-0000-0000-0000-000000000000', p_mentions: [] }) : { error: null },
    sb.from('recap_feedback').select('reason').limit(1),
    sb.from('requests').select('reference_section_id').limit(1),
    sb.from('formation_plans').select('project_id').limit(1),
    sb.from('formation_plans').select('media').limit(1)
  ]);
  schema.firstRun = !missing(a.error);
  schema.align = !missing(b.error);
  schema.sheetTake = !missing(c.error);
  schema.goal = !missing(d.error); // migration 027
  schema.trash = !missing(e.error); // migration 032
  schema.projectTrash = !missing(f.error); // migration 033
  schema.shareCards = !missing(g.error); // migration 034
  schema.joinRequests = !h.error; // migration 040 (a missing table is an error; an empty one isn't)
  schema.noteCategories = !missing(i.error); // migration 041
  schema.teamRecaps = !missing(j.error); // migration 049
  schema.choreo = !missing(k.error); // migration 057
  schema.videoKind = !missing(l.error); // migration 059
  schema.sectionEnd = !missing(m.error); // migration 060
  schema.shareLinks = !n.error; // migration 061 (a missing table is an error; an empty one isn't)
  schema.teamLinks = !missing(o.error); // migration 064
  schema.choreoAlign = !q.error; // migration 067 (a missing table is an error; an empty one isn't)
  schema.choreoCounts = !missing(u.error); // migration 068
  schema.sectionPeople = !missing(w.error); // migration 069
  schema.noteEdited = !missing(x.error); // migration 070
  schema.requestTake = !missing(y.error); // migration 070
  schema.choreoMembers = !/PGRST202|Could not find the function/i.test(`${z.error?.code} ${z.error?.message}`); // migration 071
  schema.musicMembers = !/PGRST202|Could not find the function/i.test(`${mu.error?.code} ${mu.error?.message}`); // migration 072
  schema.pageMentions = !/PGRST202|Could not find the function/i.test(`${pm.error?.code} ${pm.error?.message}`); // migration 075
  schema.recapReason = !missing(rr.error); // migration 076
  schema.assignLoop = !missing(al.error); // migration 084
  schema.formations = !fp.error; // migration 086 (a missing table is an error; an empty one isn't)
  schema.formationMedia = schema.formations && !missing(fm.error); // migration 087: music, reference video, notify, share
}
export function cols(list) {
  const drop = [...(schema.firstRun ? [] : ['is_sample', 'onboarding']), ...(schema.align ? [] : ['align']), ...(schema.goal ? [] : ['target_event_id']), ...(schema.shareCards ? [] : ['allow_share_cards']), ...(schema.noteCategories ? [] : ['category']), ...(schema.teamRecaps ? [] : ['team', 'cycle', 'auto', 'auto_recap']), ...(schema.choreo ? [] : ['choreo_video_id', 'choreo_youtube', 'choreo_title']), ...(schema.shareLinks ? [] : ['members_share_practice']), ...(schema.teamLinks ? [] : ['members_share_links']), ...(schema.choreoCounts ? [] : ['choreo_bpm', 'choreo_count_start']), ...(schema.noteEdited ? [] : ['edited_at']), ...(schema.requestTake ? [] : ['reference_take_id']), ...(schema.assignLoop ? [] : ['message', 'reference_choreo', 'reference_section_id', 'all_in_at']), ...(schema.formations ? [] : ['members_edit_formations'])];
  return drop.reduce((s, c) => s.replace(new RegExp(`,\\s*${c}\\b`, 'g'), '').replace(new RegExp(`\\b${c},\\s*`, 'g'), ''), list);
}

// The choreo video is for Practice only (migration 059): lists of videos and takes leave it out.
// Works on a videos or a takes query (both have a kind); before 059 there's nothing to leave out.
export const notChoreo = (query) => (schema.videoKind ? query.neq('kind', 'choreo') : query);

// Who can turn a share link on, change it, or turn it off (migration 064): the owner, and everyone else while the
// project lets members share. Before 064: links belonged to whoever made them (the dialog falls back to that).
export const canShareLinks = (project, isOwner) => isOwner || (schema.teamLinks ? project?.members_share_links !== false : true);

export const TAKE_BUCKET = 'takes';
export const MAX_TAKE_BYTES = 50 * 1024 * 1024;
// Sample-project media ships with the site: paths starting with "public:" are served from here, not storage.
const PUBLIC_PREFIX = 'public:';
export async function takeUrl(path, seconds = 60 * 60 * 3) {
  if (String(path).startsWith(PUBLIC_PREFIX)) return location.origin + path.slice(PUBLIC_PREFIX.length);
  const { data, error } = await sb.storage.from(TAKE_BUCKET).createSignedUrl(path, seconds);
  if (error) throw error;
  return data.signedUrl;
}
export const isPublicMedia = (path) => String(path || '').startsWith(PUBLIC_PREFIX);
export const publicMediaUrl = (path) => location.origin + path.slice(PUBLIC_PREFIX.length);
export const TAKE_TYPES = { 'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm' };

// ---------- Small DOM helpers shared by every view ----------
export const $ = (selector, root = document) => root.querySelector(selector);
export const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];
// esc lives in its own module so pages that don't load the client (the landing's formations demo) can use it too.
import { esc } from './esc.js';
export { esc };
export const initials = (name) => String(name || '?').trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase() || '?';

// Profile photos, remembered as profiles load, so any avatar can show a face instead of initials.
export const photos = new Map();
export const rememberPhotos = (rows) => { for (const p of rows || []) if (p?.id) { if (p.avatar_url) photos.set(p.id, p.avatar_url); else photos.delete(p.id); } };
// The sample project's made-up teammates (fixed ids, no login).
export const isSamplePerson = (id) => String(id || '').startsWith('5a3b0000-');
export function avatar(name, userId, cls = '') {
  const url = userId && photos.get(userId);
  if (isSamplePerson(userId)) cls += ' sample-person';
  // No photo: their initials on a color of their own, from their id, so it's the same on every screen.
  if (!url && userId) cls += ` mk-${markColor(userId) % 7}`;
  return `<span class="avatar ${cls}" title="${esc(name || '')}${isSamplePerson(userId) ? ' (sample)' : ''}">${url ? `<img src="${esc(url)}" alt="" loading="lazy" />` : esc(initials(name))}</span>`;
}
// A project's square mark: its image, or its initials on a color of its own, so projects without an image still
// look different in a list. The color comes from the project's id (or its name when the id isn't known yet), so it
// stays the same everywhere and doesn't change on rename.
const MARK_COLORS = 8;
function markColor(key) {
  let h = 2166136261;
  for (const ch of String(key || '')) h = Math.imul(h ^ ch.codePointAt(0), 16777619);
  h = Math.imul(h ^ (h >>> 16), 2246822507); // mix, so similar ids still spread across the colors
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return ((h ^ (h >>> 16)) >>> 0) % MARK_COLORS;
}
export function projectMark(project, cls = '', id = '') {
  if (project?.image_url) return `<span class="card-mark ${cls}"><img src="${esc(project.image_url)}" alt="" loading="lazy" /></span>`;
  return `<span class="card-mark mk-${markColor(project?.id || id || project?.title)} ${cls}">${esc(initials(project?.title))}</span>`;
}

// Wires [data-pick-image] / [data-remove-image] / [data-image-file] on the current screen.
export function wireImagePicker({ folder, save, done, root = document }) {
  const input = root.querySelector('[data-image-file]');
  root.querySelector('[data-pick-image]')?.addEventListener('click', () => input.click());
  input?.addEventListener('change', async () => {
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const button = root.querySelector('[data-pick-image]');
    button.disabled = true;
    button.textContent = 'Uploading…';
    try {
      const url = await uploadImage(file, folder);
      const { error } = await save(url);
      if (error) throw error;
      await done(url);
    } catch (err) {
      toast(friendlyError(err), 'error');
      button.disabled = false;
      button.textContent = 'Try again';
    }
  });
  root.querySelector('[data-remove-image]')?.addEventListener('click', async () => {
    const { error } = await save(null);
    if (error) return toast(friendlyError(error), 'error');
    await done(null);
  });
}

// Square-crops and shrinks a picked photo on the device, then stores it in the public images bucket.
export async function uploadImage(file, folder) {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/.test(file.type) && !/\.(jpe?g|png|webp|heic|heif)$/i.test(file.name)) throw new Error('Pick a JPG, PNG, or WebP image.');
  if (file.size > 25 * 1024 * 1024) throw new Error('That image is too large. Pick one under 25 MB.');
  let bitmap;
  try { bitmap = await createImageBitmap(file); } catch { throw new Error('This image format can’t be read here. Try a JPG or PNG.'); }
  const side = Math.min(bitmap.width, bitmap.height);
  const size = Math.min(512, side);
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  canvas.getContext('2d').drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close?.();
  const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', 0.85));
  const type = blob?.type === 'image/webp' ? 'webp' : 'jpg';
  const body = type === 'webp' ? blob : await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
  const path = `${folder}/${crypto.randomUUID()}.${type}`;
  const { error } = await sb.storage.from('images').upload(path, body, { contentType: `image/${type === 'jpg' ? 'jpeg' : 'webp'}`, cacheControl: '31536000' });
  if (error) throw error;
  return sb.storage.from('images').getPublicUrl(path).data.publicUrl;
}
export const fmt = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
export const fmtFine = (sec) => `${fmt(sec)}.${Math.floor((sec % 1) * 10)}`;
export const timeAgo = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
};

let toastTimer;
// action: { label, run } adds a button (e.g. Undo); the toast then stays a little longer.
export function toast(message, kind = 'info', action = null) {
  const el = $('[data-toast]');
  el.textContent = message;
  el.dataset.kind = kind;
  if (action) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'toast-action';
    b.textContent = action.label;
    b.addEventListener('click', () => { el.classList.remove('show'); action.run(); }, { once: true });
    el.append(' ', b);
  }
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), action ? 8000 : 4000);
}

// Supabase errors are often technical; keep the useful part and say what to do.
// Something that isn't there to open (deleted, in the Trash, or you're no longer in its project): a page says so,
// with a way back, and it isn't reported as an error. Supabase answers PGRST116 when a .single() finds no row.
export class Unavailable extends Error {
  constructor(title, body, back = ['/app', 'Go to Home']) {
    super(title);
    this.name = 'Unavailable';
    this.body = body;
    this.back = back;
  }
}
export const isMissingRow = (error) => error?.code === 'PGRST116';

export function friendlyError(error) {
  const msg = error?.message || String(error || 'Something went wrong.');
  const wait = msg.match(/after (\d+) seconds/i);
  if (wait) return `Wait ${wait[1]} seconds before asking for another email.`;
  if (/email rate limit/i.test(msg)) return 'We’ve hit the email limit for now. Try again a little later — or use the code from an email you already have.';
  if (/invalid or has expired|otp_expired|token has expired|token not found/i.test(msg)) return 'That link or code was already used or has expired. Each one works once — ask for a new one below.';
  if (/invalid login credentials/i.test(msg)) return 'Email or password doesn’t match. Joined before passwords? Use “Forgot password?” to set one.';
  if (/user already registered/i.test(msg)) return 'That email already has an account. Log in instead.';
  if (/password should be|weak password/i.test(msg)) return 'Pick a longer password — at least 8 characters, ideally mixing letters and numbers.';
  if (/should be different from the old/i.test(msg)) return 'That’s your current password. Choose a new one.';
  if (/provider is not enabled/i.test(msg)) return 'Google sign-in isn’t turned on yet. Use your email for now.';
  if (/rate limit|too many/i.test(msg)) return 'Too many tries. Wait a minute and try again.';
  if (/Failed to fetch|NetworkError|network/i.test(msg)) return 'Can’t reach dancerly. Check your connection and try again.';
  if (/JWT|not authenticated|session/i.test(msg)) return 'Your session ended. Log in again.';
  if (/row-level security|permission denied/i.test(msg)) return 'You don’t have permission to do that.';
  if (/Payload too large|exceeded the maximum allowed size/i.test(msg)) return 'That video is over 50 MB. Trim it or export a smaller file.';
  // A bug in the app itself (not a message written for people): never show the raw text.
  if (error instanceof TypeError || error instanceof ReferenceError || error instanceof RangeError || /cannot read prop|is not a function|is not defined|undefined is not|null is not an object/i.test(msg)) return 'Something went wrong on our end. Try again in a moment — we’ve been notified.';
  return msg;
}

// A small promise-based dialog so views can ask for a title or confirm a delete.
// Enter while typing in a key handler: false while a Korean/Japanese IME is still composing, since that
// Enter only finishes the word (acting on it would cut or double the last syllable).
export const isEnter = (event) => event.key === 'Enter' && !event.isComposing && event.keyCode !== 229;

// In a dialog form, Enter in a text field confirms. Left to the browser it would press the first button in
// the markup, which is Cancel. Required fields are still checked.
export function enterConfirms(el) {
  el.addEventListener('keydown', (event) => {
    if (!isEnter(event) || !event.target.matches('input:not([type="file"]):not([type="checkbox"]):not([type="radio"])')) return;
    event.preventDefault();
    el.querySelector('form').requestSubmit(el.querySelector('button[value="ok"]'));
  });
}

export function dialog({ title, body = '', fields = [], confirm = 'Save', cancel = 'Cancel', danger = false, extra = null }) {
  return new Promise((resolve) => {
    const el = document.createElement('dialog');
    el.className = 'dialog';
    el.innerHTML = `<form method="dialog" class="dialog-card">
      <h2>${esc(title)}</h2>${body ? `<p>${body}</p>` : ''}
      ${fields.map((f) => f.type === 'check'
        ? `<label class="check-row dialog-check"><input type="checkbox" name="${f.name}" ${f.value ? 'checked' : ''} /> <span><b>${esc(f.label)}</b>${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</span></label>`
        : f.type === 'pick'
        ? `<div class="field"><span>${esc(f.label)}</span><div class="pick-chips" role="group" aria-label="${esc(f.label)}">${f.options.map((o) => `<label class="pick-chip"><input type="checkbox" name="${f.name}" value="${esc(o.value)}" ${(f.values || []).includes(o.value) ? 'checked' : ''} />${o.html || ''}<span>${esc(o.label)}</span></label>`).join('')}</div>${f.hint || f.action ? `<small class="field-hint">${f.hint ? esc(f.hint) : ''}${f.action ? ` <button type="button" class="link-btn" data-field-action="${f.name}">${esc(f.action.label)}</button>` : ''}</small>` : ''}</div>`
        : `<label class="field"><span>${esc(f.label)}</span>${f.type === 'select'
        ? `<select name="${f.name}" ${f.required ? 'required' : ''}>${f.options.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(f.value ?? '') ? 'selected' : ''}>${esc(o.label)}</option>`).join('')}</select>`
        : f.type === 'file'
        ? `<input name="${f.name}" type="file" accept="${f.accept || ''}" ${f.required ? 'required' : ''} />`
        : f.type === 'textarea'
        ? `<textarea name="${f.name}" rows="${f.rows || 4}" maxlength="${f.max || 2000}" placeholder="${esc(f.placeholder || '')}" ${f.required ? 'required' : ''}>${esc(f.value || '')}</textarea>`
        : `<input name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value || '')}" placeholder="${esc(f.placeholder || '')}" maxlength="${f.max || 120}" ${f.required ? 'required' : ''} />`}${f.chips ? `<span class="field-chips">${f.chips.map((c) => `<button type="button" class="field-chip" data-chip="${esc(c)}" data-for="${f.name}">${esc(c)}</button>`).join('')}</span>` : ''}${f.hint ? `<small>${esc(f.hint)}</small>` : ''}</label>`).join('')}
      <!-- The side action comes last in the markup (CSS shows it on the left) so Enter and first focus never pick it. -->
      <div class="dialog-actions">${cancel === null ? '' : `<button value="cancel" formnovalidate class="btn ghost">${esc(cancel)}</button>`}<button value="ok" class="btn ${danger ? 'danger' : 'primary'}">${esc(confirm)}</button>${extra ? `<button value="extra" formnovalidate class="btn ghost danger push-left">${esc(extra)}</button>` : ''}</div>
    </form>`;
    document.body.append(el);
    el.addEventListener('close', () => {
      const ok = el.returnValue === 'ok';
      const values = Object.fromEntries(fields.map((f) => {
        const input = el.querySelector(`[name="${f.name}"]`);
        if (f.type === 'pick') return [f.name, [...el.querySelectorAll(`[name="${f.name}"]:checked`)].map((x) => x.value)];
        if (f.type === 'check') return [f.name, input.checked];
        return [f.name, f.type === 'file' ? input.files?.[0] : input.value.trim()];
      }));
      el.remove();
      const v = el.returnValue;
      // Buttons in the body can carry their own value (e.g. value="goal"): resolved as { action }.
      resolve(v === 'extra' ? { extra: true } : ok ? values : v && v !== 'cancel' ? { action: v } : null);
    });
    el.addEventListener('click', (event) => {
      const action = event.target.closest('[data-field-action]');
      if (!action) return;
      event.preventDefault();
      fields.find((f) => f.name === action.dataset.fieldAction)?.action?.run();
    });
    // Suggestion chips fill their field (e.g. a section name: Intro, Verse, Chorus…).
    el.addEventListener('click', (event) => {
      const chip = event.target.closest('[data-chip]');
      if (!chip) return;
      event.preventDefault();
      const input = el.querySelector(`[name="${chip.dataset.for}"]`);
      input.value = chip.dataset.chip;
      input.focus();
    });
    // A link in the body goes somewhere else in the app: close the dialog on the way.
    el.addEventListener('click', (event) => { if (event.target.closest('a[data-link]')) el.close('cancel'); });
    // A field can react to another (e.g. a name that follows the picked file), and a filled-in suggestion is
    // selected when you tap into it, so typing replaces it (as when renaming a file).
    const field = (name) => el.querySelector(`[name="${name}"]`);
    fields.forEach((f) => {
      const input = field(f.name);
      if (!input) return;
      if (f.onChange) input.addEventListener('change', () => f.onChange(f.type === 'file' ? input.files?.[0] : input.value, field));
      if (f.select) input.addEventListener('focus', () => { if (input.value === input.dataset.suggested) setTimeout(() => input.select()); });
      if (f.select) input.dataset.suggested = input.value;
    });
    enterConfirms(el);
    el.showModal();
    el.querySelector('input')?.focus();
  });
}

// A short list of choices: a bottom sheet on phones, a small centered card elsewhere.
// A list of choices. On a computer, opened from a button (anchor), it drops down under that button like any
// app menu; on a phone, or with no anchor, it slides up from the bottom as a sheet.
export function actionSheet({ title, actions, anchor = null }) {
  const label = (a) => `${a.iconHtml || (a.icon ? ic(a.icon, 'sheet-icon') : '')}<span class="sheet-text"><b>${a.color ? `<span class="sheet-chip" style="--cat:${esc(a.color)}">${esc(a.label)}</span>` : esc(a.label)}</b>${a.hint ? `<small>${esc(a.hint)}</small>` : ''}</span>`;
  if (anchor && matchMedia('(min-width: 901px)').matches) return dropMenu({ title, actions, anchor, label });
  return new Promise((resolve) => {
    const el = document.createElement('dialog');
    el.className = 'dialog sheet';
    el.innerHTML = `<form method="dialog" class="dialog-card">
      <h2>${esc(title)}</h2>
      <div class="sheet-actions">${actions.map((a) => `<button value="${esc(a.value)}" class="sheet-action${a.icon || a.iconHtml ? ' has-icon' : ''}${a.danger ? ' danger' : ''}${a.checked ? ' checked' : ''}"${a.checked ? ' aria-current="true"' : ''}>${label(a)}</button>`).join('')}</div>
      <button value="" class="btn ghost wide">Cancel</button>
    </form>`;
    document.body.append(el);
    el.addEventListener('click', (event) => { if (event.target === el) el.close(''); });
    el.addEventListener('close', () => { el.remove(); resolve(el.returnValue || null); });
    el.showModal();
  });
}

function dropMenu({ title, actions, anchor, label }) {
  return new Promise((resolve) => {
    const menu = document.createElement('div');
    menu.className = 'drop-menu';
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', title);
    menu.innerHTML = actions.map((a) => `<button type="button" role="menuitem" data-value="${esc(a.value)}" class="sheet-action${a.icon || a.iconHtml ? ' has-icon' : ''}${a.danger ? ' danger' : ''}${a.checked ? ' checked' : ''}"${a.checked ? ' aria-current="true"' : ''}>${label(a)}</button>`).join('');
    document.body.append(menu);
    const r = anchor.getBoundingClientRect();
    const w = Math.max(r.width, 300);
    menu.style.width = `${w}px`;
    menu.style.left = `${Math.min(r.left, innerWidth - w - 12)}px`;
    const below = r.bottom + 6;
    menu.style.top = `${below + menu.offsetHeight > innerHeight - 12 ? Math.max(12, r.top - 6 - menu.offsetHeight) : below}px`;
    anchor.setAttribute('aria-expanded', 'true');
    const items = [...menu.querySelectorAll('[role="menuitem"]')];
    const done = (value) => {
      menu.remove();
      anchor.setAttribute('aria-expanded', 'false');
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', keys, true);
      removeEventListener('resize', cancel);
      removeEventListener('scroll', cancel, true);
      if (!value) anchor.focus();
      resolve(value);
    };
    const cancel = () => done(null);
    const outside = (e) => { if (!menu.contains(e.target) && !anchor.contains(e.target)) cancel(); else if (anchor.contains(e.target)) { e.preventDefault(); cancel(); } };
    const keys = (e) => {
      const i = items.indexOf(document.activeElement);
      if (e.key === 'Escape') { e.preventDefault(); cancel(); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
      else if (e.key === 'Home') { e.preventDefault(); items[0].focus(); }
      else if (e.key === 'End') { e.preventDefault(); items[items.length - 1].focus(); }
      else if (e.key === 'Tab') cancel();
    };
    menu.addEventListener('click', (e) => { const b = e.target.closest('[role="menuitem"]'); if (b) done(b.dataset.value); });
    setTimeout(() => {
      document.addEventListener('pointerdown', outside, true);
      document.addEventListener('keydown', keys, true);
      addEventListener('resize', cancel);
      addEventListener('scroll', cancel, true);
    });
    items[0]?.focus();
  });
}

// One shared upload panel, so people can keep working while a take uploads: one bar that only moves
// forward (optimizing on the phone, then sending, then saving), time left once it can be told, and Cancel.
// Closing the tab mid-upload asks first; picking the same file again later resumes it.
let uploading = 0;
const uploads = new Set(); // AbortControllers of the uploads running now
export const isUploading = () => uploading > 0;
window.addEventListener('beforeunload', (e) => { if (uploading) { e.preventDefault(); e.returnValue = ''; } });
const PHASE = { check: 'Getting ready', prepare: 'Optimizing for smooth playback', upload: 'Uploading', resume: 'Picking up where it stopped', save: 'Finishing up' };
const left = (secs) => (secs < 60 ? 'under 1 min left' : `${Math.round(secs / 60)} min left`);
export async function withUploadBar(label, task) {
  const bar = $('[data-upload-bar]');
  const title = $('[data-ub-title]', bar), meta = $('[data-ub-meta]', bar), fill = $('[data-ub-fill]', bar), track = $('.ub-track', bar), live = $('[data-ub-live]', bar);
  const ctrl = new AbortController();
  uploads.add(ctrl);
  uploading += 1;
  title.textContent = uploading > 1 ? `${label} (+${uploading - 1} more)` : label;
  // Overall progress: optimizing (when it happens) is the first 40%, sending the rest; it never goes back.
  let shown = 0, prepared = false, phase = '', rate = null, mark = null;
  // "Uploading 61% · 2 min left"
  const draw = (p, text, eta = '') => {
    shown = Math.max(shown, Math.min(1, p));
    const pct = Math.round(shown * 100);
    fill.style.transform = `scaleX(${shown})`;
    track.setAttribute('aria-valuenow', String(pct));
    meta.textContent = `${text} ${pct}%${eta ? ` · ${eta}` : ''}`;
  };
  const stage = (name, f = null, extra = {}) => {
    if (name !== phase) { phase = name; live.textContent = `${PHASE[name] || name}: ${label}`; }
    if (name === 'prepare') { prepared = true; return draw(0.4 * (f || 0), 'Optimizing for playback'); }
    if (name === 'upload') {
      // Time left from the recent sending speed (smoothed), once a few seconds of it are known.
      const now = performance.now();
      if (mark && extra.sent > mark.sent) {
        const r = (extra.sent - mark.sent) / ((now - mark.t) / 1000);
        rate = rate ? rate * 0.8 + r * 0.2 : r;
      }
      if (!mark || now - mark.t > 1000) mark = { t: now, sent: extra.sent || 0, first: mark?.first || now };
      const known = rate && now - mark.first > 3000 && extra.total;
      const base = prepared ? 0.4 : 0;
      return draw(base + (0.97 - base) * (f || 0), PHASE.upload, known ? left((extra.total - extra.sent) / rate) : '');
    }
    if (name === 'save') return draw(0.98, PHASE.save);
    return draw(shown, PHASE[name] || name);
  };
  draw(0, PHASE.check);
  // Out of the page (hidden, inert) whenever nothing is uploading, so its words never show or get read out.
  // The hint is only in the page while something uploads (QA3: not left behind in the hidden bar).
  bar.querySelector('[data-ub-hint]').textContent = 'You can keep working. Keep this tab open until it’s done.';
  bar.hidden = false; bar.inert = false; void bar.offsetWidth;
  bar.classList.add('show');
  document.body.classList.add('is-uploading');
  document.body.style.setProperty('--upload-h', `${bar.offsetHeight}px`);
  bar.setAttribute('aria-hidden', 'false');
  try {
    const result = await task(stage, ctrl.signal);
    draw(1, 'Uploaded');
    window.dispatchEvent(new CustomEvent('dancerly:uploaded'));
    return result;
  } finally {
    uploads.delete(ctrl);
    uploading -= 1;
    // Still another upload going: keep the panel up until the last one finishes.
    if (!uploading) {
      bar.classList.remove('show');
      document.body.classList.remove('is-uploading');
      bar.setAttribute('aria-hidden', 'true');
      setTimeout(() => { if (!uploading) { fill.style.transform = 'scaleX(0)'; bar.hidden = true; bar.inert = true; bar.querySelector('[data-ub-hint]').textContent = ''; } }, 300);
    }
  }
}
// Cancel asks first: an upload can take minutes, and stopping it throws that away.
document.addEventListener('click', async (e) => {
  if (!e.target.closest('[data-ub-cancel]') || !uploading) return;
  const yes = await dialog({ title: 'Cancel this upload?', body: 'What’s been sent so far is discarded. You can upload the video again anytime.', confirm: 'Cancel upload', cancel: 'Keep uploading', danger: true });
  if (yes) uploads.forEach((c) => c.abort());
});
// Upload code throws this when the person stops it: say so calmly, not as an error.
export const wasCanceled = (err) => err?.name === 'AbortError';

// Project members with their display names, owner first.
export async function loadMembers(projectId) {
  const { data: members, error } = await sb.from('project_members').select('user_id, role, joined_at').eq('project_id', projectId);
  if (error) throw error;
  const { data: profiles } = await sb.from('profiles').select('id, display_name, avatar_url').in('id', members.map((m) => m.user_id));
  rememberPhotos(profiles);
  const names = Object.fromEntries((profiles || []).map((p) => [p.id, p.display_name]));
  return members.map((m) => ({ ...m, name: names[m.user_id] || 'Member' })).sort((a, b) => (a.role === 'owner' ? -1 : 0) - (b.role === 'owner' ? -1 : 0));
}

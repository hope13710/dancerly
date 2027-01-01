// Small UI pieces for the lab: escaping, toasts, a bottom sheet (a centered dialog on wide screens), a menu.
export { ic } from '/app/icons.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

let toastTimer = 0;
export function toast(text) {
  let node = $('.fm-toast');
  if (!node) { node = document.createElement('div'); node.className = 'fm-toast'; node.setAttribute('role', 'status'); document.body.appendChild(node); }
  node.textContent = text;
  node.classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => node.classList.remove('on'), 2600);
}

// A sheet with a title, a body, and actions. Resolves with the pressed action's value (null when dismissed).
export function sheet({ title, body = '', actions = [], onOpen } = {}) {
  return new Promise((resolve) => {
    const back = document.createElement('div');
    back.className = 'fm-sheet-back';
    back.innerHTML = `<div class="fm-sheet" role="dialog" aria-modal="true" aria-labelledby="fm-sheet-title"><h2 id="fm-sheet-title">${esc(title)}</h2><div class="fm-sheet-body">${body}</div><div class="fm-sheet-actions">${actions.map((a, i) => `<button type="button" class="fm-btn ${a.kind || ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}</div></div>`;
    document.body.appendChild(back);
    const prev = document.activeElement;
    const close = (value) => { back.remove(); document.removeEventListener('keydown', onKey); prev?.focus?.(); resolve(value); };
    const onKey = (ev) => { if (ev.key === 'Escape') close(null); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', (ev) => {
      if (ev.target === back) return close(null);
      const b = ev.target.closest('[data-i]');
      if (!b) return;
      const a = actions[Number(b.dataset.i)];
      const value = a.value !== undefined ? a.value : true;
      if (a.read) { const v = a.read(back); if (v === false) return; close(v); } else close(value);
    });
    onOpen?.(back, close);
    requestAnimationFrame(() => (back.querySelector('input, textarea, select') || back.querySelector('.fm-btn.primary') || back.querySelector('.fm-btn'))?.focus());
  });
}

// A menu under a button. items: [{ label, icon, danger, run }]
export function menu(anchor, items) {
  $('.fm-menu')?.remove();
  const m = document.createElement('div');
  m.className = 'fm-menu';
  m.setAttribute('role', 'menu');
  m.innerHTML = items.map((it, i) => `<button type="button" role="menuitem" data-i="${i}" class="${it.danger ? 'danger' : ''}">${esc(it.label)}</button>`).join('');
  document.body.appendChild(m);
  const r = anchor.getBoundingClientRect();
  m.style.top = `${Math.min(window.innerHeight - m.offsetHeight - 8, r.bottom + 6)}px`;
  m.style.left = `${Math.max(8, Math.min(window.innerWidth - m.offsetWidth - 8, r.right - m.offsetWidth))}px`;
  const close = () => { m.remove(); document.removeEventListener('pointerdown', outside, true); };
  const outside = (ev) => { if (!m.contains(ev.target)) close(); };
  setTimeout(() => document.addEventListener('pointerdown', outside, true));
  m.addEventListener('click', (ev) => { const b = ev.target.closest('[data-i]'); if (!b) return; close(); items[Number(b.dataset.i)].run(); });
  m.querySelector('button')?.focus();
}

// Picks a file from the device.
export function pickFile(accept) {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = accept;
    input.onchange = () => resolve(input.files?.[0] || null);
    input.click();
  });
}

export const ago = (iso) => {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
};

// The lab's first screen: your pieces, and a new one in two taps (a name and how many dancers).
import { listPieces, savePiece } from './store.js';
import { newPiece, sortScenes, pieceLength, clock, MAX_DANCERS } from './model.js';
import { thumb } from './stage.js';
import { $, esc, ic, sheet, ago } from './ui.js';

export function mountHome(root, { go }) {
  const pieces = listPieces();
  root.innerHTML = `
  <div class="fm-home">
    <header class="fm-home-top">
      <a class="fm-brand" href="/" aria-label="dancerly home"><img src="/logo-wordmark.png" alt="dancerly" width="542" height="128" /></a>
      <span class="fm-lab">Lab</span>
    </header>
    <section class="fm-home-head">
      <h1>Formations</h1>
      <p>Plan who stands where, count by count, and watch the whole piece move. Line it up with the choreo video, then check a practice against it.</p>
      <button type="button" class="fm-btn primary large" data-new>${ic('plus')}New piece</button>
    </section>
    <ul class="fm-pieces">${pieces.map((p) => {
      const first = sortScenes(p.scenes)[0];
      const pts = first ? p.dancers.map((d) => first.pos[d.id] || { x: 0, y: 2.5 }) : [];
      return `<li><a href="#/p/${p.id}" class="fm-piece">
        <span class="fm-piece-pic">${thumb(pts, p.dancers.map((d) => d.color), { w: 96, h: 60, r: 4, stage: p.stage })}</span>
        <span class="fm-piece-text"><b>${esc(p.title)}</b><span>${p.dancers.length} dancers · ${p.scenes.length} formation${p.scenes.length === 1 ? '' : 's'} · ${clock(pieceLength(p))}</span><em>${p.sample ? 'Sample' : `Edited ${ago(p.updatedAt)}`}</em></span>
        ${ic('right')}
      </a></li>`;
    }).join('')}</ul>
    <p class="fm-footnote">A preview of what’s coming to dancerly. Pieces and videos here stay in this browser only: they aren’t in your account or shared with your team.</p>
  </div>`;

  $('[data-new]', root).addEventListener('click', async () => {
    let count = 6;
    const result = await sheet({
      title: 'New piece',
      body: `
        <label class="fm-field"><span>Name</span><input data-title maxlength="80" placeholder="Showcase opener" /></label>
        <div class="fm-field"><span>Dancers</span>
          <div class="fm-stepper"><button type="button" class="fm-key" data-dec aria-label="Fewer dancers">−</button><output data-count aria-live="polite">${count}</output><button type="button" class="fm-key" data-inc aria-label="More dancers">+</button></div>
          <small>You can name them now or later. Change the number any time.</small></div>`,
      actions: [{ label: 'Cancel', value: null }, { label: 'Create', kind: 'primary', read: (n) => ({ title: n.querySelector('[data-title]').value.trim() || 'Untitled piece', dancers: count }) }],
      onOpen: (n) => {
        const out = n.querySelector('[data-count]');
        n.querySelector('[data-dec]').addEventListener('click', () => { count = Math.max(1, count - 1); out.textContent = count; });
        n.querySelector('[data-inc]').addEventListener('click', () => { count = Math.min(MAX_DANCERS, count + 1); out.textContent = count; });
      }
    });
    if (!result) return;
    const piece = newPiece(result);
    savePiece(piece);
    go(`#/p/${piece.id}`);
  });
  return () => {};
}

// Formations lab: a separate space to try formation planning before it joins the app. Hash routes, so it works as
// one static page anywhere:
//   #/                                 pieces
//   #/p/:id                            editor
//   #/p/:id/practice                   practice videos
//   #/p/:id/practice/:pid              review a practice
//   #/p/:id/practice/:pid/line-up      line a practice up with the piece
import { mountHome } from './home.js';
import { mountEditor } from './editor.js';
import { mountPractices, mountReview, mountLineUp } from './practice.js';

const root = document.getElementById('fm-root');
let unmount = () => {};

const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };

function route() {
  unmount();
  document.querySelectorAll('.fm-sheet-back, .fm-menu').forEach((n) => n.remove());
  const parts = location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);
  const ctx = { go };
  root.scrollTop = 0;
  window.scrollTo(0, 0);
  if (parts[0] === 'p' && parts[1]) {
    const [, id, section, pid, sub] = parts;
    if (section === 'practice' && pid && sub === 'line-up') unmount = mountLineUp(root, id, pid, ctx);
    else if (section === 'practice' && pid) unmount = mountReview(root, id, pid, ctx);
    else if (section === 'practice') unmount = mountPractices(root, id, ctx);
    else unmount = mountEditor(root, id, ctx);
  } else unmount = mountHome(root, ctx);
  document.body.dataset.view = parts[0] === 'p' ? (parts[2] || 'editor') : 'home';
}

window.addEventListener('hashchange', route);
route();

// Browser translators read "dancerly" as an English word (dancer + -ly) and turn it into "dance-like" in
// Korean and other languages. Marking the name translate="no" keeps it as is; the sentence around it still
// translates. Covers what's on the page now and whatever is rendered later.
const NAME = /dancerly/i;
const SKIP = 'script, style, textarea, input, [contenteditable], [translate="no"]';

function wrapText(node) {
  const parent = node.parentElement;
  if (!parent || parent.closest(SKIP)) return;
  const text = node.nodeValue;
  // A link, an email or a domain ("dancerly.app", "help@dancerly.app") is left alone: it isn't a word to translate.
  const parts = text.split(/(?<![\w@./-])(dancerly)(?![\w@-]|\.\w)/i);
  if (parts.length < 2) return;
  const frag = document.createDocumentFragment();
  parts.forEach((part, i) => {
    if (i % 2) {
      const span = document.createElement('span');
      span.setAttribute('translate', 'no');
      span.textContent = part;
      frag.append(span);
    } else if (part) frag.append(part);
  });
  // In a flex or grid box every piece would become its own item and the line would break differently,
  // so the sentence stays together in one plain span there.
  if (/flex|grid/.test(getComputedStyle(parent).display)) {
    const whole = document.createElement('span');
    whole.append(frag);
    node.replaceWith(whole);
  } else node.replaceWith(frag);
}

function mark(root) {
  if (root.nodeType === Node.TEXT_NODE) { if (NAME.test(root.nodeValue)) wrapText(root); return; }
  if (root.nodeType !== Node.ELEMENT_NODE) return;
  // The logo: its alt text and the link's "dancerly home" label.
  for (const img of root.matches?.('img[alt="dancerly"]') ? [root] : root.querySelectorAll('img[alt="dancerly"]')) {
    (img.closest('a') || img).setAttribute('translate', 'no');
  }
  if (!NAME.test(root.textContent)) return;
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (NAME.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const found = [];
  while (walker.nextNode()) found.push(walker.currentNode);
  found.forEach(wrapText);
}

export function keepBrandName(root = document.body) {
  mark(root);
  new MutationObserver((records) => {
    for (const r of records) {
      if (r.type === 'characterData') mark(r.target);
      else r.addedNodes.forEach(mark);
    }
  }).observe(root, { childList: true, subtree: true, characterData: true });
}

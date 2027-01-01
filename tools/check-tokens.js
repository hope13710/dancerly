// Keeps the app's look on its tokens (app/tokens.css): counts raw values in app/app.css that should be tokens
// and fails the build if any count goes up from tools/token-baseline.json. Counts going down is the goal;
// run `node tools/check-tokens.js --update` after cleaning some up to lock the lower numbers in.
// Raw colors, font sizes and radii that have a token belong in tokens; ones that don't are a new decision,
// made in tokens.css first.
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const css = readFileSync(new URL('app/app.css', root), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const baselineUrl = new URL('tools/token-baseline.json', root);

const count = (re) => (css.match(re) || []).length;
const now = {
  'raw colors (#hex)': count(/#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3}\b/g),
  'raw rgba()': count(/rgba?\(\s*\d/g),
  'raw font sizes (px)': count(/font-size:\s*\d+(\.\d+)?px/g),
  'raw radii (px)': count(/border-radius:\s*\d+px/g),
  'raw box-shadows': count(/box-shadow:(?!\s*(?:none|var\())[^;]*\d/g),
  // Spacing: px in padding, margin and gap, other than 0, 1px hairlines and negatives (a few are deliberate).
  'raw spacing (px)': (css.match(/(?<![-\w])(?:padding|margin|gap|row-gap|column-gap)(?:-[a-z-]+)?\s*:[^;}]*/g) || []).reduce((n, d) => n + (d.split(':').slice(1).join(':').match(/(?<![\w.-])(?!1px)\d+px/g) || []).length, 0),
  '!important': count(/!important/g),
  // The old short names from before tokens.css (--muted, --line, …): screens use the semantic roles instead, which
  // also change on the dark stage.
  'old aliases (--muted, --line, …)': count(/var\(--(?:bg|surface|ink|muted|line|accent|accent-dark|accent-soft|ok|ok-soft|warn|warn-soft|danger|dark|dark-2|dark-3|radius|shadow)\)/g),
  // Palette shades used by a screen directly, instead of the role they play.
  'palette shades in screens': count(/var\(--color-(?:neutral|slate|violet|green|amber|orange|red|blue)-\d+\)/g),
  'raw durations': count(/(?:transition|animation)[^;{}]*?(?<![\w-])\d*\.?\d+m?s\b/g),
  'raw z-index': count(/z-index:\s*\d{2,}/g)
};

if (process.argv.includes('--update')) {
  writeFileSync(baselineUrl, `${JSON.stringify(now, null, 2)}\n`);
  console.log('Token baseline updated:', now);
  process.exit(0);
}

const baseline = JSON.parse(readFileSync(baselineUrl, 'utf8'));
const worse = Object.entries(now).filter(([k, v]) => v > (baseline[k] ?? 0));
if (worse.length) {
  console.error('\nDesign tokens: app/app.css has new raw values. Use the tokens in app/tokens.css instead');
  console.error('(or add a token there first, if this really is a new color, size or radius):');
  for (const [k, v] of worse) console.error(`  ${k}: ${v} (was ${baseline[k]})`);
  console.error('');
  process.exit(1);
}
const better = Object.entries(now).filter(([k, v]) => v < baseline[k]);
if (better.length) console.log('Design tokens: fewer raw values than the baseline:', Object.fromEntries(better), '(run node tools/check-tokens.js --update)');

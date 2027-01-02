// Static build for hosts like Vercel: copies the site into dist/ (server.js is only for local dev).
import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { readFile } from 'node:fs/promises';
import { buildSitemap } from './sitemap.js';
import * as esbuild from 'esbuild';
import { fmCss } from './tools/fm-css.js';

// The look stays on the design tokens: no new raw colors, font sizes or radii in app/app.css.
await import('./tools/check-tokens.js');

const files = ['index.html', '404.html', 'landing.css', 'landing.js', 'landing-fm.js', 'terms.html', 'privacy.html', 'legal.css', 'legal.js', 'logo-wordmark.png', 'favicon.png', 'apple-touch-icon.png', 'icon-512.png', 'og-image.png', 'logo.svg'];
await rm('dist', { recursive: true, force: true });
await mkdir('dist');
await Promise.all(files.map((file) => cp(file, `dist/${file}`)));
// The footer's year is the year of the build, so it never goes stale ("© 2026" in the source).
const year = String(new Date().getUTCFullYear());
await Promise.all(files.filter((f) => f.endsWith('.html')).map(async (f) => {
  const html = await readFile(`dist/${f}`, 'utf8');
  await writeFile(`dist/${f}`, html.replace(/© \d{4} dancerly/g, `© ${year} dancerly`));
}));
await cp('app', 'dist/app', { recursive: true });
await bundleApp();
await cp('public', 'dist', { recursive: true });
await writeFile('dist/sitemap.xml', await buildSitemap());
// The landing's formations demo: the app's own stage and timeline styles (tools/fm-css.js).
await writeFile('dist/landing-fm.css', await fmCss());
// The deployed version: the app compares it with the one it started with (app/update.js).
await writeFile('dist/version.json', JSON.stringify({ v: process.env.VERCEL_GIT_COMMIT_SHA || String(Date.now()) }));
console.log(`Built ${files.length} files and the app/ folder into dist/`);

// The app's ~55 modules go out as a few minified files with the content's hash in their names, so a first visit
// is a handful of requests instead of a chain of them, and a return visit reuses them (vercel.json caches
// /app/build/ for good). The vendor files stay as they are: their names already carry their version.
// The source modules are still copied above, for anything that asks for them by name.
async function bundleApp() {
  const vendor = {
    name: 'vendor',
    setup(b) { b.onResolve({ filter: /\/vendor\/[^/]+\.js$/ }, (args) => ({ path: `/app/vendor/${args.path.split('/').pop()}`, external: true })); }
  };
  const result = await esbuild.build({
    entryPoints: ['app/main.js'],
    bundle: true, splitting: true, format: 'esm', minify: true, target: 'es2020',
    outdir: 'dist/app/build', entryNames: 'main-[hash]', chunkNames: '[name]-[hash]',
    plugins: [vendor], metafile: true, legalComments: 'none', logLevel: 'warning'
  });
  const outputs = result.metafile.outputs;
  const entry = Object.keys(outputs).find((f) => outputs[f].entryPoint === 'app/main.js');
  // What the entry needs straight away, fetched alongside it instead of after it.
  const first = new Set();
  const walk = (f) => { for (const i of outputs[f].imports) if (i.kind === 'import-statement' && !i.external && !first.has(i.path)) { first.add(i.path); walk(i.path); } };
  walk(entry);
  const url = (f) => `/${f.replace(/^dist\//, '')}`;
  const html = await readFile('dist/app/index.html', 'utf8');
  const tag = '<script type="module" src="/app/main.js"></script>';
  if (!html.includes(tag)) throw new Error('app/index.html: the main.js script tag changed; update build.js');
  await writeFile('dist/app/index.html', html.replace(tag, [...first].map((f) => `<link rel="modulepreload" href="${url(f)}" />`).concat(`<script type="module" src="${url(entry)}"></script>`).join('\n    ')));
  console.log(`Bundled the app into ${Object.keys(outputs).length} files (${url(entry)})`);
}

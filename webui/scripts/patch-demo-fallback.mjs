// Make the adapter-static fallback page servable from any subdirectory.
//
// SvelteKit already computes the runtime base from `location` (hash router +
// relative paths), but the fallback page's <link> tags and boot import()
// URLs are emitted root-absolute (`/app/...`) because the page's depth is
// unknown at build time. The demo is served from exactly one place — the
// directory holding this index.html — so rewriting them to `./app/...`
// makes the page relocatable (e.g. under /demo/webui/ on stratoweave.org).
// The demo build puts its files in app/ (kit.appDir in svelte.config.js).
import { readFileSync, writeFileSync } from 'node:fs';

const page = new URL('../build-demo/index.html', import.meta.url);

const html = readFileSync(page, 'utf8');
const patched = html.replaceAll('"/app/', '"./app/');

if (patched.includes('"/app/') || !patched.includes('"./app/')) {
  console.error('patch-demo-fallback: expected ./app/ references only');
  process.exit(1);
}

writeFileSync(page, patched);
console.log('patch-demo-fallback: rewrote /app/ references to ./app/ in build-demo/index.html');

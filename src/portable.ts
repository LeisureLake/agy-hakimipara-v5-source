import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { build } from 'esbuild';
import { portableEntries } from './portable-entries.js';

// Run directly after tsc. Keep the original module boundaries for both installed builds.
const media = resolve('dist/core/v5');
mkdirSync('dist/modular/v5', { recursive: true });
for (const entry of portableEntries) copyFileSync('dist/core/' + entry, 'dist/modular/' + entry);

// The gateway and optional site adapter must see the very same extractPublicVideo
// function. A shared transport bundle also keeps the cache and queue singletons.
const engine = './public-video-engine.js';
const request = './public-video-request.js';
const result = await build({
  stdin: { contents: `export * from '${engine}'; export * from '${request}';`, resolveDir: media },
  bundle: true, platform: 'node', target: 'node22', format: 'esm', write: false,
  external: ['../voice-core.js', '../safe-fetch.js', './social-video-format.js'],
});
const gateway = readFileSync(resolve(media, 'public-video.js'), 'utf8');
if (!gateway.includes(engine)) throw Error('Portable gateway is missing the media engine');
writeFileSync(resolve(media, request), result.outputFiles[0]!.contents);
writeFileSync(resolve(media, engine), `export * from '${request}';\n`);
writeFileSync(resolve(media, 'public-video.js'), gateway.replaceAll(engine, request));

// Ship the same provider table to the browser without requiring ESM on the console page.
const view = resolve('dist/public/views/external-reasoning.js');
const script = readFileSync(view, 'utf8');
await build({
  stdin: { contents: "import { reasoningPolicy } from './reasoning-policy.js';\n" + script, resolveDir: media },
  bundle: true, platform: 'browser', target: 'es2022', format: 'iife', minifySyntax: true, outfile: view,
});

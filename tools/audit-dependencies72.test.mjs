import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';

const root = '.runtime-ts/src';
// v4.9.10 checks the literal bridge path. Keep the exception limited to format helpers.
const mediaHelpers = new Set(['getImageDimensions', 'mimeFromBuffer', 'mimeFromUrl']);

test('the shared media API preserves the original format helpers', async () => {
  const pipeline = await import('../.runtime-ts/src/bridge/media-pipeline.js');
  const formats = await import('../.runtime-ts/src/v5/media-formats.js');
  for (const name of mediaHelpers) {
    assert.equal(typeof formats[name], 'function');
    assert.equal(pipeline[name], formats[name], name);
  }
});

test('installed ESM graph has no cycles or reverse adapter imports, including literal import()', () => {
  const files = readdirSync(root, { recursive: true })
    .map(name => name.replaceAll('\\', '/')).filter(name => /\.m?js$/.test(name));
  const graph = new Map(files.map(file => [file, new Set()]));
  for (const [file, edges] of graph) {
    const code = readFileSync(root + '/' + file, 'utf8');
    const tree = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
    function visit(node) {
      const spec = ts.isImportDeclaration(node) || ts.isExportDeclaration(node) ? node.moduleSpecifier
        : ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword ? node.arguments[0] : null;
      if (spec && ts.isStringLiteralLike(spec) && spec.text.startsWith('.')) {
        const target = posix.join(posix.dirname(file), spec.text);
        if (!target.startsWith('../')) {
          assert.ok(graph.has(target), file + ' missing ' + target);
          edges.add(target);
        }
        const layer = target.split('/')[0];
        if (['bridge', 'routes'].includes(layer) && file !== 'bridge.js') {
          assert.notEqual(file, 'bridge/media-pipeline.js', 'shared media implementation depends on an adapter');
          if (file === 'routes/social-v2-media.js' && layer === 'bridge') {
            assert.equal(target, 'bridge/media-pipeline.js');
            assert.ok(ts.isImportDeclaration(node), 'media route must use static imports');
            const clause = node.importClause;
            const bindings = clause?.namedBindings;
            assert.ok(!clause?.name && bindings && ts.isNamedImports(bindings) && bindings.elements.length,
              'media route must import named helpers only');
            for (const item of bindings.elements) {
              const name = (item.propertyName ?? item.name).text;
              assert.ok(mediaHelpers.has(name), 'unexpected media bridge dependency: ' + name);
            }
          } else assert.equal(file.split('/')[0], layer, file + ' imports ' + target);
        }
        assert.doesNotMatch(target, /^\.\.\/(?:public|desktop|tests|scripts)\//);
      }
      ts.forEachChild(node, visit);
    }
    visit(tree);
  }
  const active = new Set(), done = new Set();
  function walk(file) {
    if (done.has(file)) return;
    assert.ok(!active.has(file), [...active, file].join(' -> '));
    active.add(file);
    graph.get(file).forEach(walk);
    active.delete(file);
    done.add(file);
  }
  files.forEach(walk);
});

test('installed and portable media adapters reference their own shared engine', async () => {
  const installed = await import('../.runtime-ts/src/v5/public-video.js');
  const portable = await import('../dist/core/v5/public-video.js');
  assert.deepEqual(Object.keys(installed), Object.keys(portable));
  for (const [entry, adapter] of [
    [installed, await import('../.runtime-ts/src/social-video-extractor.js')],
    [portable, await import('../dist/core/social-video-extractor.js')],
  ]) {
    assert.equal(entry.extractPublicVideo, adapter.extractVideoFromSocialUrl);
    assert.equal(entry.ssrfSafeRequest, adapter.ssrfSafeRequest);
  }
});

test('fetch and media transports share the address policy implementation', async () => {
  const media = await import('../.runtime-ts/src/v5/public-video-request.js');
  const fetch = await import('../.runtime-ts/src/v5/fetch-addresses.js');
  const addresses = await import('../.runtime-ts/src/v5/ip-classification.js');
  assert.equal(fetch.isPrivateIp, addresses.isPrivateIp);
  assert.equal(media.isPrivateIp, addresses.isPrivateIp);
  assert.equal(media.parseEmbeddedIpv4, addresses.parseEmbeddedIpv4);
});

test('classic browser script and server use the same provider decisions independently', async () => {
  const context = { URL };
  runInNewContext(readFileSync('.runtime-ts/public/views/external-reasoning.js', 'utf8'), context);
  const { resolveExternalReasoning } = await import('../.runtime-ts/src/v5/external-config.js');
  for (const host of ['api.deepseek.com', 'api.openai.com', 'openrouter.ai', 'example.org']) {
    const config = { openaiBaseUrl: 'https://' + host, openaiModel: 'o3' };
    assert.equal(JSON.stringify(context.HakimiReasoning.resolve(config)), JSON.stringify(resolveExternalReasoning(config)));
  }
});

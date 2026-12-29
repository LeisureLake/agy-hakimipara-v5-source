import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, mkdirSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {checkPlugins} from './plugin-boundary92.mjs';

function fixture(t, files) {
  const root = mkdtempSync(path.join(tmpdir(), 'plugin-boundary-'));
  t.after(() => rmSync(root, {recursive:true, force:true}));
  for (const [name, code] of Object.entries(files)) {
    const file = path.join(root, name);
    mkdirSync(path.dirname(file), {recursive:true});
    writeFileSync(file, code);
  }
  return checkPlugins(root);
}

test('standalone plugins may use package files, node modules and local SDK contracts', t => {
  assert.deepEqual(fixture(t, {
    'src/mods/my-plugin/handlers/read.mts': "import {readFile} from 'node:fs/promises'; export * from '../state.mjs';",
    'resources/docs/guides/plugin-development/sdk/index.ts': "import type {Plugin} from './sdk.d.ts';",
    'src/extensions/demo.mts': "// import '../../core/bridge.js'\nconst msg = 'require(privateModule)';",
    'src/mods/hakimi-heart/heart.mts': "import type {HeartState as Shared} from '../../core/memory/hakimi-heart-engine.js';",
  }), []);
});

test('a plugin cannot import its host, another plugin or a nonliteral target', t => {
  const files = {
    'src/mods/test/entry.mts': "import type {Config} from '../../core/bridge.js';",
    'src/market-catalog/src/demo/index.mts': "export * from '../other/private.mjs';",
    'src/extensions/demo.mts': "type Internal = import('../core/bridge.js').Runtime;",
    'resources/extensions/demo.js': "require('agy-hakimipara/src/bridge.js');",
    'resources/mods/demo/main.cjs': "require.resolve('..\\\\..\\\\src\\\\bridge.js');",
    'src/mods/hakimi-heart/heart.mts': "import {view} from '../../core/memory/hakimi-heart-engine.js';",
    'src/mods/late/index.mjs': "import(name);",
    'src/mods/relative/index.mjs': "import('%2e%2e/other/entry.mjs');",
    'resources/docs/guides/plugin-development/sdk/index.ts': "import('file:///src/core/bridge.js');",
    'src/core/v5/developer-check.ts': "import './host-rpc.js';",
    'src/core/extension-scaffold-templates.ts': "const indexSource = `import '../../core/bridge.js'; export const id = ${value};`;",
  };
  const errors = fixture(t, files);
  assert.equal(errors.length, Object.keys(files).length, errors.join('\n'));
  for (const file of Object.keys(files)) assert.ok(errors.some(e => e.startsWith(file)), file);
});

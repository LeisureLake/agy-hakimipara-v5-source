import {test} from 'node:test';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';
import {readFileSync} from 'node:fs';
import {readConsoleHtmlCached} from '../.runtime-ts/src/console-template-assembler.js';

const html=readFileSync(new URL('../.runtime-ts/public/console.html', import.meta.url),'utf8');
for (const [surface,source] of [['packaged',html],['assembled',readConsoleHtmlCached(fileURLToPath(new URL('../.runtime-ts/', import.meta.url)))]]) {
  test(surface+' market publishes its entry points only after all panel renderers',()=>{
    const views=[...source.matchAll(/<script src="\/views\/([\w-]+)\.js" defer>/g)].map(m=>m[1]);
    assert.equal(views.filter(v=>v==='market').length,1);
    for (const name of ['v5-market-library','v5-extension-capsule','v5-market-browser','market-developer']) {
      assert.ok(views.includes(name) && views.indexOf(name)<views.indexOf('market'),name);
    }
  });
}
test('cached assembly retains the market dependency order',()=>{
  const root=fileURLToPath(new URL('../.runtime-ts/', import.meta.url));
  const first=readConsoleHtmlCached(root);
  assert.ok(first.includes('/views/v5-market-library.js'));
  assert.equal(readConsoleHtmlCached(root),first);
});

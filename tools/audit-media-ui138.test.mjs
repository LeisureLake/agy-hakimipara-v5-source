import assert from 'node:assert/strict';
import test from 'node:test';
import { inflateRawSync } from 'node:zlib';
import { resolve } from 'node:path';
import { buildMcpConsoleHtml } from '../.runtime-ts/src/mcp-console-app.js';
import { readConsoleHtmlCached } from '../.runtime-ts/src/console-template-assembler.js';

test('MCP keeps static controls visible and restores every panel control once', () => {
  const bundled = buildMcpConsoleHtml();
  assert.ok(Buffer.byteLength(bundled) < 3445 * 1024);
  for (const id of [
    'petMasterEnableCheckbox','petCheckUpstreamBtn','petOpenUpstreamRepoLink','petDisabledNotice',
    'memLinkedGroupsDetails','memLgSourceInput','memLgTargetInput','silentToggle',
    'v2TtsOpenaiPreserveMarkup','v2TtsDashscopePanel','liveActiveOpsBar','liveDecisionPanel',
  ]) assert.ok(bundled.includes('id="' + id + '"'), id);

  const markup = html => html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const restored = markup(bundled).replace(
    / data-mcp-html="([^"]+)" data-mcp-size="(\d+)">/g,
    (_,encoded,size) => {
      const bytes = inflateRawSync(Buffer.from(encoded,'base64'));
      assert.equal(bytes.length, Number(size));
      return '>' + bytes.toString('utf8');
    },
  );
  assert.ok(!restored.includes('data-mcp-html='), 'nested panels would miss the initial restore pass');
  const ids = html => [...html.matchAll(/<(?:input|button|select|textarea)\b[^>]*\sid="([^"]+)"/gi)].map(m=>m[1]).sort();
  const expected = ids(markup(readConsoleHtmlCached(resolve('.runtime-ts'))));
  assert.ok(expected.includes('studioGenArchiveEnabled') && expected.includes('v2MediaLimitsSaveBtn'));
  assert.deepEqual(ids(restored), expected);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { inspectRoleV2Filter as legacy } from '../compat/src/role-card.js';
import { inspectRoleV2Filter as current } from '../.runtime-ts/src/role-card.js';

test('role filter preserves exact v4 metadata, counts and line budgets across mixed sections', () => {
  const cases = [
    ['---', 'name: 旧版', 'note: "[SILENT]"', '---', '# [v1] 旧', '', '按空格', '# (v2) 新', '用空格'],
    ['起始 🐾', '## 回复示例', '输出 [SILENT]', '### 示例', '自动转发', '## 规则', '空格代表', ''],
    ['# 〔一代〕', '  ', '## [reserved2] 新', '空格分句 [silent] 按空格', '普通内容', '回复会自动'],
    ['# 旧版', '换行', '# (v1)', '保留空行', '', '# (2 代)', '结束'],
  ];
  for (const rows of cases) {
    for (const eol of ['\n', '\r\n']) {
      const card = rows.join(eol);
      for (const maxChars of [0, 1, 4, 8, 13, 30, Infinity]) {
        const report = current(card, { maxChars });
        assert.deepEqual(report, legacy(card, { maxChars }));
        for (const entry of report.filteredLines) assert.equal(report.lines[entry.lineNumber - 1], entry);
      }
    }
  }
});

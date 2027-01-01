import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

// Review signal only. Keep all enforcement in the per-module gates.
const run = (command, args) => execFileSync(command, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
const peaks = JSON.parse(run(process.execPath, ['tools/check-complexity74.mjs', '--details']));
const touches = new Map();
let history = 'unavailable';
if (fs.existsSync('.git')) {
  history = run('git', ['rev-parse', '--is-shallow-repository']).trim() === 'true' ? 'shallow' : 'full';
  const files = run('git', [
    'log',
    '--since=30.days.ago',
    '--no-merges',
    '--format=',
    '--name-only',
    '--',
    'src',
  ]);
  for (const file of files.split(/\r?\n/)) if (file) touches.set(file, 1 + (touches.get(file) ?? 0));
}
const items = peaks.map(({ file, peak, line }) => ({
  file,
  peak,
  line,
  lines: fs.readFileSync(file, 'utf8').trimEnd().split('\n').length,
  commits: history === 'unavailable' ? null : (touches.get(file) ?? 0),
}));
const hotspots = items
  .filter((r) => r.peak >= 30 && (r.commits === null || r.commits >= 3))
  .sort((a, b) => b.commits - a.commits || b.peak - a.peak || a.file.localeCompare(b.file));
const summary = {
  history,
  days: 30,
  modules: items.length,
  over900: items.filter((r) => r.lines >= 900).length,
  peak30: items.filter((r) => r.peak >= 30).length,
  reviewCandidates: hotspots.length,
};
console.log(JSON.stringify({ ...summary, top: process.argv.includes('--details') ? hotspots : hotspots.slice(0, 12) }, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
  const lines = [
    '### 维护性复核（近 30 天）',
    '',
    '历史范围 ' + history + '，候选模块 ' + hotspots.length,
    '',
    '| 文件 | 触及提交数 | 分支峰值 | 行数 |',
    '| --- | ---: | ---: | ---: |',
  ];
  for (const row of hotspots.slice(0, 12))
    lines.push(
      '| ' +
        row.file +
        ':' +
        row.line +
        ' | ' +
        (row.commits ?? '未知') +
        ' | ' +
        row.peak +
        ' | ' +
        row.lines +
        ' |',
    );
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join('\n') + '\n');
}

import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { resolve, dirname, join, sep } from 'node:path';
import { parseTestSuiteList, runTestSuitePool } from './scripts/run-tests.mjs';

// Execute the exact upstream files in a temporary copy of the independent distribution.
// No baseline implementation is put on the module resolution path.
const hashes: Record<string, string> = JSON.parse(readFileSync('regression-hashes.json', 'utf8'));
function original(file: string) {
  const input = resolve('compat', file);
  if (!input.startsWith(resolve('compat') + sep)) throw Error(file);
  const bytes = readFileSync(input);
  if (
    createHash('sha256')
      .update(file === 'package.json' ? bytes.toString().replaceAll('\r\n', '\n') : bytes)
      .digest('hex') !== hashes[file]
  )
    throw Error('4.9.10 回归文件已变动 ' + file);
  return bytes;
}
const suites = parseTestSuiteList(JSON.parse(original('package.json').toString()).scripts.test);
if (suites.length !== 196 || suites.some((f) => !hashes[f])) throw Error('原版套件清单不完整');
mkdirSync('.data', { recursive: true });
const scratch = mkdtempSync(resolve('.data', 'regression-'));
const rootDir = join(scratch, 'app');
try {
  cpSync(resolve('.runtime-ts'), rootDir, { recursive: true });
  for (const file of Object.keys(hashes)) {
    if (file === 'package.json') continue;
    if (
      !/^scripts\/(?:test-|helpers\/|fixtures\/)|^src\/core\/session-router\.test\.mjs$/.test(file)
    )
      throw Error(file);
    const target = resolve(rootDir, file);
    if (!target.startsWith(rootDir + sep)) throw Error(file);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, original(file));
  }
  process.env.QQ_CAT_DATA_DIR = join(scratch, 'data');
  mkdirSync(process.env.QQ_CAT_DATA_DIR);
  process.env.QQ_CAT_SIDECAR_MODE = '0';
  for (const key of [
    'ANTIGRAVITY_LS_ADDRESS',
    'ANTIGRAVITY_CSRF_TOKEN',
    'AZURE_SPEECH_KEY',
    'AZURE_SPEECH_REGION',
  ])
    delete process.env[key];
  const result = await runTestSuitePool(suites, {
    rootDir,
    // Leave enough CPU for subprocesses with short first-output deadlines on Windows.
    concurrency: process.platform === 'win32' ? 2 : 4,
    timeoutMs: 90000,
    logPrefix: '[independent]',
  });
  writeFileSync(
    'dist/regression-standalone.json',
    JSON.stringify(
      { ...result, passed: result.total - result.failedFiles.length, suites },
      null,
      2,
    ),
  );
  console.log('独立版原始回归', result.total - result.failedFiles.length, '/', result.total);
  if (!result.ok) process.exitCode = 1;
} finally {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5 });
}

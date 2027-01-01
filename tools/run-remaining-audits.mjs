// Keep timing-sensitive suites in their dedicated CI steps. Run any other
// top-level audit (including newly added files) serially in the same build.
import { readFileSync } from 'node:fs';
import { matchesGlob } from 'node:path';
import { suites, runAudits } from './run-source-audits.mjs';

const root = new URL('../', import.meta.url);
const workflow = readFileSync(new URL('.github/workflows/source-ci.yml', root), 'utf8');
const scheduled = workflow.split(/\r?\n/)
  .filter(line => /^\s*-?\s*run: node .*--test\s/.test(line) ||
    /^\s*\$remaining = @\(Get-ChildItem -Path /.test(line))
  .flatMap(line => line.match(/tools\/audit-[\w.*?\[\]-]+\.test\.mjs/g) ?? []);

// check:quality runs the 77/78 files under V8 coverage in check-coverage78.
if (workflow.includes('run: npm run check:quality')) scheduled.push('tools/audit-*7[78].test.mjs');
runAudits(suites.filter(file => !scheduled.some(pattern => matchesGlob(file, pattern))));

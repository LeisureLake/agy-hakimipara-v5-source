import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Set this before test imports. Some 4.9.10 modules initialize state during evaluation.
const sandbox = mkdtempSync(join(tmpdir(), 'hakimipara-test-'));
process.env.QQ_CAT_DATA_DIR = sandbox;
process.env.QQ_CAT_SIDECAR_MODE = '0';
delete process.env.ANTIGRAVITY_LS_ADDRESS;
delete process.env.ANTIGRAVITY_CSRF_TOKEN;
process.once('exit', () => rmSync(sandbox, { recursive: true, force: true, maxRetries: 3 }));

import { spawn } from 'node:child_process';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
export function launch(
  mode: 'check' | 'start',
  startDir = process.env.QQ_CAT_DATA_DIR?.trim() || '.data/start',
) {
  const data = mode === 'check' ? resolve('.data/check') : resolve(startDir);
  mkdirSync(data, { recursive: true });
  const child = spawn(
    process.execPath,
    [
      mode === 'check' ? 'scripts/check-all.mjs' : 'src/bridge.js',
      ...(mode === 'check' && process.argv.includes('--serial') ? ['--serial'] : []),
    ],
    {
      cwd: resolve(mode === 'start' && process.argv.includes('--standalone') ? '.runtime-ts' : '.runtime'),
      stdio: 'inherit',
      env: { ...process.env, QQ_CAT_DATA_DIR: data, QQ_CAT_SIDECAR_MODE: '0' },
    },
  );
  child.once('exit', (code) => {
    process.exitCode = code ?? 1;
  });
}

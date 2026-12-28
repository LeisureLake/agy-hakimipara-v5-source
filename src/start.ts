import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { recoverMigration } from './core/v5/migration-files.js';
import { launch } from './launch.js';

const root = resolve(process.env.QQ_CAT_DATA_DIR?.trim() || '.data/start');
console.log('运行数据目录', root);
const path = resolve(root, 'config.json');
mkdirSync(root, { recursive: true });
recoverMigration(root);
if (!existsSync(path)) {
  const example: unknown = JSON.parse(
    readFileSync(
      resolve(
        existsSync('resources/config.example.json') ? 'resources' : '.runtime-ts',
        'config.example.json',
      ),
      'utf8',
    ),
  );
  if (!example || typeof example !== 'object' || Array.isArray(example)) throw Error('无效的配置模板');
  const config = {
    ...example,
    consolePort: 35120,
    allowAllWhenEmpty: false,
    allow: { private: [], groups: [] },
  };
  writeFileSync(path, JSON.stringify(config, null, 2) + '\n', {
    flag: 'wx',
    mode: 0o600,
  });
}
if (!process.argv.includes('--init-only')) {
  if (process.argv.includes('--lite')) {
    const { startLite } = await import('./lite/server.js');
    const app = await startLite(root);
    console.log('QQ 简洁模式 http://127.0.0.1:' + app.port);
    process.once('SIGINT', app.close);
    process.once('SIGTERM', app.close);
  } else launch('start', root);
}

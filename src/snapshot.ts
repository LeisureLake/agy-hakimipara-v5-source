import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  rmSync,
  openSync,
  readSync,
  closeSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { basename, dirname, join, resolve, sep } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

function digest(file: string, buf: Buffer) {
  const fd = openSync(file, 'r');
  const hash = createHash('sha256');
  try {
    for (;;) {
      const count = readSync(fd, buf, 0, buf.length, null);
      if (!count) return hash.digest('hex');
      hash.update(buf.subarray(0, count));
    }
  } finally {
    closeSync(fd);
  }
}
// Offline only. Copy WAL pairs together, then open only the copies for integrity checks.
export function snapshot(source: string, destination: string) {
  const root = realpathSync(source);
  function requireSettledMigration() {
    if (lstatSync(join(root, '.hakimi-import-pending'), { throwIfNoEntry: false }))
      throw Error('存在未完成的迁移，请先在原目录恢复并停服后再创建快照');
  }
  requireSettledMigration();
  const target = resolve(destination);
  if (existsSync(target)) throw Error('目标已存在，拒绝覆盖');
  if (!lstatSync(join(root, 'config.json')).isFile()) throw Error('缺少 config.json');
  let ancestor = dirname(target);
  while (!existsSync(ancestor)) {
    if (dirname(ancestor) === ancestor) throw Error('目标路径无效');
    ancestor = dirname(ancestor);
  }
  if ((realpathSync(ancestor) + sep).toLowerCase().startsWith((root + sep).toLowerCase()))
    throw Error('目标不能在源目录内');
  mkdirSync(dirname(target), { recursive: true });
  const parent = realpathSync(dirname(target));
  if ((parent + sep).toLowerCase().startsWith((root + sep).toLowerCase()))
    throw Error('目标不能在源目录内');
  const staging = mkdtempSync(join(parent, '.import-'));
  const buffer = Buffer.allocUnsafe(256 * 1024);
  const excluded: string[] = [];
  let copied = 0;
  try {
    const inventory = new Map<string, string>();
    const databases: string[] = [];
    const allowed = [
      'config.json',
      'slang.json',
      'lite.json',
      'roles',
      'state',
      'assets',
      'audio',
      'cat-workspace',
      'extensions',
      'mods',
    ];
    for (const name of readdirSync(root)) if (!allowed.includes(name)) excluded.push(name);
    function visit(rel: string, verify: boolean) {
      const src = join(root, rel);
      const dst = join(staging, rel);
      const st = lstatSync(src);
      if (st.isSymbolicLink()) throw Error('不支持链接目录或文件 ' + rel);
      if (st.isDirectory()) {
        if (verify && !existsSync(dst)) throw Error('目录变化 ' + rel);
        if (!verify) mkdirSync(dst, { recursive: true });
        for (const name of readdirSync(src)) visit(join(rel, name), verify);
        return;
      }
      if (!st.isFile()) throw Error('不支持的文件 ' + rel);
      const signature = [st.size, st.mtimeMs, st.ctimeMs].join('/');
      const skip =
        /\.pid$|-(?:shm)$|^.*\.lock$/i.test(basename(rel)) &&
        !/^(extensions|mods|cat-workspace)[\\/]/.test(rel);
      if (verify) {
        if (!skip && digest(src, buffer) !== digest(dst, buffer)) throw Error('文件内容不匹配 ' + rel);
        if (inventory.get(rel) !== signature) throw Error('复制期间源文件变动，请停服后重试');
        inventory.delete(rel);
        return;
      }
      inventory.set(rel, signature);
      if (skip) {
        excluded.push(rel.split(sep).join('/'));
        return;
      }
      copyFileSync(src, dst);
      copied++;
      if (/\.(?:db|sqlite|sqlite3)$/i.test(rel)) databases.push(dst);
    }
    for (const verify of [false, true]) {
      for (const name of allowed) if (existsSync(join(root, name))) visit(name, verify);
    }
    if (inventory.size) throw Error('源文件在复制时消失');
    const config: unknown = JSON.parse(
      readFileSync(join(staging, 'config.json'), 'utf8').replace(/^\uFEFF/, ''),
    );
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw Error('配置格式无效');
    for (const file of databases) {
      const db = new DatabaseSync(file);
      try {
        if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') throw Error('数据库校验未通过');
      } finally {
        db.close();
      }
    }
    if (existsSync(target)) throw Error('目标已存在');
    requireSettledMigration();
    renameSync(staging, target);
    return { databases: databases.length, copied, excluded };
  } catch (error) {
    if (
      dirname(staging) === parent &&
      /^\.import-[A-Za-z0-9]{6}$/.test(basename(staging)) &&
      existsSync(staging) &&
      realpathSync(staging) === staging
    )
      rmSync(staging, { recursive: true, force: true });
    throw error;
  }
}

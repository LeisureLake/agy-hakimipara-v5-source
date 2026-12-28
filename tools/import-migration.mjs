#!/usr/bin/env node
// Run from the 5.0 project after building the standalone distribution.
import fs from 'node:fs';
import path from 'node:path';

const [input, directory, ...flags] = process.argv.slice(2);
if (!input || !directory || flags.some(flag => !['--apply', '--no-roles', '--no-slang'].includes(flag))) {
  console.error('用法：node tools/import-migration.mjs <迁移包.json> <目标数据目录> [--no-roles] [--no-slang] [--apply]');
  process.exitCode = 2;
} else {
  const { createConfigSnapshotManager, MIGRATION_BUNDLE_FORMAT } =
    await import('../.runtime-ts/src/config-snapshots.js');
  const { maxOfflineBundleBytes } = await import('../.runtime-ts/src/v5/migration-files.js');
  const dataDir = path.resolve(directory);
  const stat = fs.statSync(input);
  if (!stat.isFile() || stat.size > maxOfflineBundleBytes * 2)
    throw Error('请选择 256 MiB 以内的迁移包文件');
  const bundle = JSON.parse(fs.readFileSync(input, 'utf8').replace(/^\uFEFF/, ''));
  if (bundle?.format !== MIGRATION_BUNDLE_FORMAT) throw Error('迁移包格式无效');
  if (flags.includes('--no-roles')) delete bundle.roles;
  if (flags.includes('--no-slang')) delete bundle.slang;
  if (Buffer.byteLength(JSON.stringify(bundle)) > maxOfflineBundleBytes)
    throw Error('迁移包超过 128 MiB，可用 --no-roles 或 --no-slang 缩减内容');
  console.log('目标目录', dataDir);
  console.log('待导入角色卡', Object.keys(bundle.roles ?? {}).length, '黑话词库', bundle.slang !== undefined);
  if (flags.includes('--apply')) {
    const result = createConfigSnapshotManager({ dataDir }).importMigrationBundle(bundle);
    console.log('迁移完成，已写入角色卡', result.appliedRoles, '保留本机配置项', result.retainedFields);
    if (result.backupId) console.log('原配置快照', result.backupId);
  } else {
    console.log('仅预览，尚未写入。请先退出应用并备份目标数据目录，确认后加 --apply 导入。');
  }
}

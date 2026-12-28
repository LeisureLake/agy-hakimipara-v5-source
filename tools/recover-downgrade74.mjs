// Offline recovery only. Keep the pre-downgrade archive and the later working
// copy untouched. A fresh destination is published after verification.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { snapshot } from '../dist/snapshot.js';
import { exportRoles } from '../.runtime-ts/src/v5/migration-files.js';

const compactFields = ['privateCompactCount', 'lastPrivateCompactAt', 'privateCompactFailedAt'];

function readSessions(root) {
  const file = path.join(root, 'state', 'agy-sessions.json');
  if (!fs.existsSync(file)) return;
  if (!fs.lstatSync(path.dirname(file)).isDirectory() || !fs.lstatSync(file).isFile())
    throw Error('会话路径必须是普通文件');
  const data = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  if (data.version !== 1 || !data.sessions || typeof data.sessions !== 'object' || Array.isArray(data.sessions))
    throw Error('不支持的会话存档格式');
  return { file, data };
}

function sameSession(prior, current) {
  return prior && current && prior.createdAt > 0 && prior.createdAt === current.createdAt &&
    prior.sessionKey && prior.sessionKey === current.sessionKey &&
    prior.conversationId === current.conversationId && prior.workspaceId === current.workspaceId;
}

function mergeSessionMetadata(saved, staged, report) {
  const before = readSessions(saved);
  const after = readSessions(staged);
  if (!before) return;
  for (const [id, old] of Object.entries(before.data.sessions)) {
    if (!old || !compactFields.some(field => Object.hasOwn(old, field))) continue;
    const sessions = after?.data.sessions;
    const current = sessions && Object.hasOwn(sessions, id) ? sessions[id] : null;
    if (!sameSession(old, current)) {
      report.unmatchedSessions++;
      continue;
    }
    for (const key of compactFields) {
      if (Object.hasOwn(current, key) || !Number.isSafeInteger(old[key]) || old[key] < 0) continue;
      current[key] = old[key];
      report.restoredFields++;
    }
  }
  if (report.restoredFields) {
    const bytes = JSON.stringify(after.data, null, 2) + '\n';
    fs.writeFileSync(after.file, bytes, { flush: true });
    if (fs.readFileSync(after.file, 'utf8') !== bytes) throw Error('会话恢复校验失败');
  }
}

function mergeMissingRoles(saved, staged, report) {
  const prior = exportRoles(saved);
  const active = exportRoles(staged);
  const canonical = name => name.normalize('NFC').toLowerCase();
  const existing = new Map(Object.keys(active).map(name => [canonical(name), name]));
  for (const [name, text] of Object.entries(prior)) {
    const current = existing.get(canonical(name));
    if (current) {
      if (current !== name || active[current] !== text) report.roleConflicts++;
      continue;
    }
    const roles = path.join(staged, 'roles');
    fs.mkdirSync(roles, { recursive: true });
    const file = path.join(roles, name);
    fs.writeFileSync(file, text, { flag: 'wx', mode: 0o600, flush: true });
    if (fs.readFileSync(file, 'utf8') !== text) throw Error('角色卡恢复校验失败');
    report.restoredRoles++;
  }
}

export function recoverDowngrade(backup, working, output) {
  const saved = fs.realpathSync(backup);
  const source = fs.realpathSync(working);
  const destination = path.join(fs.realpathSync(path.dirname(output)), path.basename(output));
  if (fs.existsSync(destination)) throw Error('目标已存在，拒绝覆盖');
  for (const root of [saved, source]) {
    if ((destination + path.sep).toLowerCase().startsWith((root + path.sep).toLowerCase()))
      throw Error('恢复目标必须在原目录之外');
    if (fs.lstatSync(path.join(root, '.hakimi-import-pending'), { throwIfNoEntry: false }))
      throw Error('请先处理未完成的迁移');
  }
  const report = { restoredRoles: 0, roleConflicts: 0, restoredFields: 0, unmatchedSessions: 0 };
  const temp = fs.mkdtempSync(path.join(path.dirname(destination), '.restore-'));
  try {
    const staged = path.join(temp, 'verified');
    const { excluded } = snapshot(source, staged);
    mergeMissingRoles(saved, staged, report);
    mergeSessionMetadata(saved, staged, report);
    if (fs.existsSync(destination)) throw Error('目标已存在，拒绝覆盖');
    fs.renameSync(staged, destination);
    return { ...report, excludedBySnapshot: excluded.length };
  } finally {
    fs.rmSync(temp, { recursive: true, force: true });
  }
}

if (process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url) {
  if (process.argv.length !== 5)
    throw Error('用法 node tools/recover-downgrade74.mjs 降级前备份 旧版使用后的副本 不存在的新目录');
  console.log(JSON.stringify(recoverDowngrade(...process.argv.slice(2))));
}

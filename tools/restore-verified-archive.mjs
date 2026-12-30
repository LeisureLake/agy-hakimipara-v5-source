// Offline rollback into a NEW directory only. The parent must already be private.
// Usage: node tools/restore-verified-archive.mjs <private-root> <manifest-sha256>
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export function digest(file) {
  const hash = createHash('sha256');
  const fd = fs.openSync(file, 'r');
  const chunk = Buffer.allocUnsafe(1024 * 1024);
  try {
    for (let n; (n = fs.readSync(fd, chunk));) hash.update(chunk.subarray(0, n));
    return hash.digest('hex');
  } finally {
    fs.closeSync(fd);
  }
}

export function inventory(root, expected) {
  let count = 0;
  const folders = [];
  function walk(relative) {
    const full = path.join(root, relative);
    const stat = fs.lstatSync(full);
    if (stat.isSymbolicLink()) throw Error('Archive contains a link');
    if (stat.isDirectory()) {
      folders.push(relative);
      for (const name of fs.readdirSync(full)) walk(path.posix.join(relative, name));
    } else {
      if (!stat.isFile() || !Object.hasOwn(expected, relative) || digest(full) !== expected[relative])
        throw Error('Archive content mismatch');
      count++;
    }
  }
  walk('');
  if (!count || count !== Object.keys(expected).length) throw Error('Incomplete archive');
  return folders.sort();
}

export function restoreVerifiedArchive(parent, checksum) {
  const root = fs.realpathSync(parent);
  const manifest = path.join(root, 'sha256.json');
  const source = path.join(root, 'backup');
  if (fs.lstatSync(manifest).isSymbolicLink() || digest(manifest) !== checksum)
    throw Error('Manifest mismatch');
  const hashes = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  const folders = inventory(source, hashes);
  const target = fs.mkdtempSync(path.join(root, 'restore-'));
  for (const folder of folders) if (folder) fs.mkdirSync(path.join(target, folder), { mode: 0o700 });
  for (const key of Object.keys(hashes)) {
    const old = path.join(source, key);
    const file = path.join(target, key);
    const stat = fs.statSync(old);
    fs.copyFileSync(old, file, fs.constants.COPYFILE_EXCL);
    fs.utimesSync(file, stat.atime, stat.mtime);
  }
  if (JSON.stringify(inventory(target, hashes)) !== JSON.stringify(folders))
    throw Error('Directory mismatch');
  return { target, files: Object.keys(hashes).length, directories: folders.length - 1 };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(restoreVerifiedArchive(process.argv[2], process.argv[3])));
  } catch {
    console.error('Restore failed. Do not start the application on an unverified copy.');
    process.exitCode = 1;
  }
}

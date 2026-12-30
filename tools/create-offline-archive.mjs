// Stop the app before archiving. The destination parent must be private.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { digest, inventory } from './restore-verified-archive.mjs';

export function createOfflineArchive(source, parent) {
  const root = fs.realpathSync(source);
  const container = fs.realpathSync(parent);
  const relative = path.relative(root, container);
  if (!relative || (!path.isAbsolute(relative) && relative.split(path.sep)[0] !== '..'))
    throw Error('Choose a separate destination');
  if (!fs.lstatSync(path.join(root, 'config.json')).isFile()) throw Error('Missing config');
  const archive = fs.mkdtempSync(path.join(container, 'hakimi-archive-'));
  const backup = path.join(archive, 'backup');
  const files = Object.create(null);
  function copy(key) {
    const file = path.join(root, key);
    const target = path.join(backup, key);
    const attr = fs.lstatSync(file);
    if (attr.isSymbolicLink()) throw Error('Links are not supported');
    if (attr.isDirectory()) {
      fs.mkdirSync(target, {mode: 0o700});
      for (const name of fs.readdirSync(file)) copy(path.posix.join(key, name));
    } else {
      if (!attr.isFile()) throw Error('Unsupported entry');
      fs.copyFileSync(file, target, fs.constants.COPYFILE_EXCL);
      fs.utimesSync(target, attr.atime, attr.mtime);
      files[key] = digest(target);
    }
  }
  copy('');
  const dirs = inventory(root, files);
  if (JSON.stringify(dirs) !== JSON.stringify(inventory(backup, files)))
    throw Error('Directory mismatch');
  const manifest = path.join(archive,'sha256.json');
  fs.writeFileSync(manifest, JSON.stringify(files), {flag:'wx', mode:0o600});
  return { archive, checksum: digest(manifest), files:Object.keys(files).length };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    console.log(JSON.stringify(createOfflineArchive(process.argv[2], process.argv[3])));
  } catch {
    console.error('Archive failed. Keep the original. Stop writers and check the private destination.');
    process.exitCode = 1;
  }
}

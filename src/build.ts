import { portableEntries } from './portable-entries.js';
import { format } from 'prettier';
import { transform } from 'esbuild';
import {cp, readFile, writeFile} from 'node:fs/promises';
import ts from 'typescript';
import { describeCompatibility } from './compatibility.js';

// The 4.9.10 scheduler can run as a standalone source fragment. Bundle its
// pure priority policy in the same scope as the queue and replay functions.
// The public helper exports and the inlined implementation share one source.
function bundleWakeScheduler(runtime: string): string {
  const helper = readFileSync('dist/core/v5/wake-scheduler-helpers.js', 'utf8');
  const source = ts.createSourceFile('helpers.js', helper, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const table = source.statements
    .filter(ts.isVariableStatement)
    .find((s) => s.declarationList.declarations[0]?.name.getText() === 'WAKE_PRIORITY');
  const priority = source.statements
    .filter(ts.isFunctionDeclaration)
    .find((f) => f.name?.text === 'wakePriorityV2');
  const tree = ts.createSourceFile('scheduler.js', runtime, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);

  const index = tree.statements.findIndex((node) =>
    ts.isVariableStatement(node) && node.declarationList.declarations[0]?.name.getText(tree) === 'WAKE_PRIORITY',
  );
  const [runtimeTable, runtimePriority, freeze, entry] = tree.statements.slice(index, index + 4);
  // Only replace the two policy aliases and their freeze. Fail if a future edit
  // inserts another statement here, rather than omitting it from the release.
  if (
    !table || !priority?.body || index < 0 || !runtimeTable ||
    runtimeTable.getText(tree) !== 'const WAKE_PRIORITY = schedulerPriority;' ||
    runtimePriority?.getText(tree) !== 'const wakePriorityV2 = schedulerWakePriority;' ||
    freeze?.getText(tree) !== 'Object.freeze(WAKE_PRIORITY);' ||
    !entry || !ts.isFunctionDeclaration(entry) || entry.name?.text !== 'latestIncomingV2'
  ) throw new Error('Unexpected wake scheduler policy or queue entry');
  const policy = [
    table.declarationList.getText(source) + ';',
    'Object.freeze(WAKE_PRIORITY);',
    helper.slice(priority.modifiers?.at(-1)?.end ?? priority.getStart(), priority.end).trim(),
  ].join('\n');
  return runtime.slice(0, runtimeTable.getStart(tree)) + policy + '\n' + runtime.slice(entry.getStart(tree));
}

// Keep the two-space indentation used by the bridge's source-level integration tests.
// A line inside a template literal or multi-line string is data, not indentation.
function formatBridge(source: string): string {
  const file = ts.createSourceFile('bridge.js', source, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
  const protectedLines = new Set<number>();
  const inlineGuards = new Set<number>();
  function visit(node: ts.Node) {
    // Restore compact one-line guards without changing comments or any string contents.
    if (
      ts.isIfStatement(node) &&
      !node.elseStatement &&
      (ts.isReturnStatement(node.thenStatement) || ts.isExpressionStatement(node.thenStatement))
    ) {
      const start = file.getLineAndCharacterOfPosition(node.getStart(file)).line;
      const end = file.getLineAndCharacterOfPosition(node.end).line;
      if (
        end === start + 1 &&
        node.getWidth(file) <= 160 &&
        /^\s*\n\s*$/.test(source.slice(node.thenStatement.getFullStart(), node.thenStatement.getStart(file)))
      ) {
        inlineGuards.add(end);
      }
    }
    if (ts.isStringLiteralLike(node) || ts.isTemplateLiteralToken(node)) {
      const start = file.getLineAndCharacterOfPosition(node.getStart(file)).line;
      const end = file.getLineAndCharacterOfPosition(node.end).line;
      for (let i = start + 1; i <= end; i++) protectedLines.add(i);
    } else ts.forEachChild(node, visit);
  }
  visit(file);
  const lines: string[] = [];
  source.split('\n').forEach((s, i) => {
    if (protectedLines.has(i)) lines.push(s);
    else if (inlineGuards.has(i) && lines.length) lines[lines.length - 1] += ' ' + s.trimStart();
    else lines.push(s.replace(/^(?: {4})+/, (spaces) => ' '.repeat(spaces.length / 2)));
  });
  return lines.join('\n');
}
import {
  COMPAT_ONLY_FILES,
  REQUIRED_RUNTIME_FILES,
  verifyPluginRuntimeFiles,
} from './core/install-manifest.js';
import { checkExports } from './exports.js';
import {
  readdirSync,
  unlinkSync,
  copyFileSync,
  mkdirSync,
  readFileSync,
  existsSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve, sep } from 'node:path';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const standalone = process.argv.includes('--standalone');
const target = resolve(standalone ? '.runtime-ts' : '.runtime');
const compatPaths = new Set(COMPAT_ONLY_FILES.map((parts) => parts.join('/')));
const extraRoots = ['scripts', 'cat-workspace', 'market-catalog', 'mods'] as const;
const files = readFileSync('baseline.txt', 'utf8').trim().split(/\r?\n/);
// The OneBot launcher is also distributed with just the original seven public files.
// Link its internal ESM helpers locally, leaving SDK and runtime dependencies external.
function packageClient(file: string, input: string) {
  const source = readFileSync(input, 'utf8');
  if (file !== 'src/mcp-onebot-safe.js') return source;
  const linked = new Set<string>();
  const code = source.replace(/^import .* from '\.\/(onebot-mcp\/(?:tool-contract|tool-registry)|v5\/mcp-stdio)\.js';$/gm, (_, name: string) => {
    linked.add(name);
    return readFileSync(resolve('dist/core', name + '.js'), 'utf8')
      .replace("import { z } from 'zod';", '')
      .replace("from './runtime-config-and-http.js'", "from './onebot-mcp/runtime-config-and-http.js'")
      .replace(/^export function /gm, 'function ');
  });
  if (linked.size !== 3) throw Error('OneBot 内部模块打包不完整');
  return code;
}

const versionedClients = new Set(['src/mcp-host-server.js', 'src/mcp-onebot-safe.js', 'src/web-search.js']);
const version: string = JSON.parse(
  readFileSync(standalone ? 'resources/package.json' : 'compat/package.json', 'utf8'),
).version;
const additions = new Map<string, string>();
import { developerMarkdownKit } from './developer-guide.js';
const guideFile='public/views/hakimipara-ai.md';
import { officialPackages } from './official-packages.js';
const bundled = await officialPackages();
const bundledChecks = ['scripts/qzone-cli.test.mjs','scripts/qzone-cli-live.mjs',
  ...['specialists','image','lens-browser','measure','onebot','queues','recheck','state'].map(name => 'scripts/repair-' + name + '.mjs')];
for (const name of bundledChecks)
  bundled.set(name,await readFile('resources/'+name));
const generatedAssets = [guideFile,...[...bundled.keys()].filter(name=>!files.includes(name))];
import { developerAssets, writeDeveloperView } from './developer-kit.js';
const standaloneModules = new Set([
  'src/generated-image-archive.js',
  'public/views/market-developer.js', 'src/memory/mentioned-members.js', 'sidecars/pet/lib/host-client.mjs',
  'src/reverse-image-routing.js', 'src/reverse-image-specialists.js', 'src/bridge/image-search-cache.js',
  'src/serpapi-lens.js', 'src/serpapi-quota.js', 'src/bridge/image-search-persistence.js',
  'src/google-lens.js', 'src/google-web-detection.js', 'src/reverse-image-settings.js', 'src/bridge/reverse-image-search.js',
]);
const internalModule = (file: string) => standaloneModules.has(file) ||
  file.startsWith('sidecars/wechat-bridge/v5-') ||
  file.startsWith('sidecars/pet/renderer/v5-') ||
  file.startsWith('src/onebot-mcp/tool-') || file.startsWith('src/v5/') || file.startsWith('src/bridge/v5-') || file.startsWith('public/views/v5-');
const replacements = new Map<string, string>();
for (const [source, runtime] of [
  ['core', 'src'],
  ['sidecars', 'sidecars'],
  ['desktop', 'desktop'],
  ['hooks', 'hooks'],
  ['extensions', 'extensions'],
  ['public', 'public'],
  ...extraRoots.map((root) => [root, root] as const),
] as const) {
  if (!existsSync(resolve('src', source))) continue;
  for (const file of readdirSync('src/' + source, {
    recursive: true,
    encoding: 'utf8',
  })) {
    if (!/\.[mc]?ts$/.test(file) || /\.d\.[mc]?ts$/.test(file)) continue;
    const js = file.replaceAll('\\', '/').replace(/ts$/, 'js');
    const path = runtime + '/' + js;
    if (!standalone && (extraRoots.some((root) => root === source))) continue;
    if (internalModule(path)) {
      if (files.includes(path)) throw Error('新增模块与兼容层重名 ' + path);
      const modular = source === 'core' && portableEntries.has(js);
      additions.set(path, resolve('dist', modular ? 'modular' : source, js));
    } else replacements.set(path, resolve('dist', source, js));
  }
}
const installed = new Set(REQUIRED_RUNTIME_FILES.map((parts) => parts.join('/')));
for(const asset of generatedAssets) if(!installed.has(asset)) throw Error('缺少静态文件 '+asset);
for (const file of additions.keys()) {
  if (!installed.has(file)) throw Error('安装清单缺少新增文件 ' + file);
}
for (const file of installed) {
  if (internalModule(file) && !additions.has(file)) throw Error('安装清单引用不存在的文件 ' + file);
}
const modules = files.filter(
  (f) => /^(src|public|hooks|extensions|sidecars|desktop)\//.test(f) && /\.m?js$/.test(f),
);
const rewritten = modules.filter((f) => replacements.has(f));
const remaining = modules.filter((f) => !replacements.has(f));
const compatibility = describeCompatibility(remaining);
for (const { file, implementations } of compatibility) {
  for (const module of implementations) {
    if (!additions.has(module)) throw Error(file + ' 缺少已登记的 TypeScript 实现 ' + module);
  }
}
const originalTestHashes: Record<string, string> = standalone
  ? JSON.parse(readFileSync('regression-hashes.json', 'utf8'))
  : {};
const isOriginalTest = (file: string) => file.startsWith('scripts/test-');
const outputFiles = standalone ? files.filter((file) => !isOriginalTest(file)) : files;
const auxiliaryScripts = outputFiles.filter((f) => /\.m?js$/.test(f) && !modules.includes(f));
if (standalone) {
  for (const file of [...modules, ...auxiliaryScripts]) {
    if (!replacements.has(file)) throw Error('独立构建缺少 TypeScript 实现 ' + file);
  }
  // Remove only obsolete copies recorded by the previous assembler, never edited files.
  for (const file of files.filter(isOriginalTest)) {
    const old = resolve(target, file);
    if (!old.startsWith(target + sep)) throw Error(file);
    if (!existsSync(old)) continue;
    const digest = createHash('sha256').update(readFileSync(old)).digest('hex');
    if (digest !== originalTestHashes[file]) throw Error('旧测试副本有修改，已保留 ' + file);
    unlinkSync(old);
  }
} else {
  const checkedExports = rewritten.reduce(
    (count, file) => count + checkExports(resolve('compat', file), replacements.get(file)!),
    0,
  );
  console.log('Checked exports:', checkedExports);
  const auxiliary = modules.filter((file) => /\.(test|example)\.m?js$|\/vendor\//.test(file));
  const lineCount = (paths: string[]) =>
    paths.reduce(
      (count, file) => count + readFileSync(resolve('compat', file), 'utf8').split(/\r?\n/).length,
      0,
    );
  const baselineLines = {
    rewritten: lineCount(rewritten),
    remaining: lineCount(remaining),
  };
  const report = {
    baselineLines,
    additions: [...additions.keys()],
    auxiliary,
    checkedExports,
    baseline: files.length,
    modules: modules.length,
    rewritten,
    remaining,
    compatibility,
  };
  const sections = Map.groupBy(modules, (file) => {
    const parts = file.split('/');
    return parts[0] === 'src' && parts.length > 2 ? parts.slice(0, 2).join('/') : parts[0]!;
  });
  const lines = [
    '# 5.0 运行模块迁移清单',
    '',
    '仅统计基线中的 JS 和 MJS 文件。新增入口及简洁模式另计。导出名称检查不验证函数行为。',
    '',
    '已替换 ' +
      rewritten.length +
      ' 个模块，保留 ' +
      remaining.length +
      ' 个旧模块，已检查 ' +
      checkedExports +
      ' 个导出名称。',
    '',
    '按旧文件统计，已替换部分约 ' +
      baselineLines.rewritten +
      ' 行，仍沿用部分约 ' +
      baselineLines.remaining +
      ' 行。行数含空行和注释，不能换算成功能完成率。',
    '',
    ...(compatibility.length
      ? [
          '## 已部分迁移、仍保留 4.9.10 代码的模块',
          '',
          ...compatibility.map(
            ({ file, reason, implementations }) =>
              '- `' + file + '`　' + reason + '\n  - ' + implementations.join('、'),
          ),
          '',
          '## 文件统计',
          '',
        ]
      : []),
    '新增内部文件单列，不计入基线模块数。' + [...additions.keys()].join('、'),
    '',
    '总数包含测试、示例和第三方库。对应文件为 ' + auxiliary.join('、') + '。',
    '',
    '| 基线目录 | 已替换 | 仍沿用 |',
    '| --- | ---: | ---: |',
  ];
  for (const [section, items] of sections) {
    const count = items.filter((item) => replacements.has(item)).length;
    lines.push('| ' + section + ' | ' + count + ' | ' + (items.length - count) + ' |');
  }
  for (const [section, items] of sections) {
    lines.push('', '## ' + section, '');
    for (const file of items) lines.push('- [' + (replacements.has(file) ? 'x' : ' ') + '] ' + file);
  }
  writeFileSync('dist/migration.md', lines.join('\n') + '\n');
  writeFileSync('dist/migration.json', JSON.stringify(report, null, 2));
  console.log('Runtime modules:', rewritten.length, 'TypeScript,', remaining.length, 'legacy');
}
// Legacy source-level checks expect one-line guard clauses in these modules.

function includeViewModules(page: string): string {
  const modules: Record<string, string[]> = {
  'overview-dashboard': ['v5-overview-metrics', 'v5-overview-cards', 'v5-overview-preview', 'overview-dashboard'],
  'router': ['v5-route-layout','v5-route-status','router','v5-route-actions'],
  'live': ['live','v5-live-sessions','v5-live-blocks','v5-live-stream'],
  'social-v2': ['social-v2','v5-social-form','v5-social-hub','v5-social-activity'],
  'navigation-motion': ['navigation-motion', 'v5-navigation-overlays'],
  'usage': ['v5-usage-chart', 'usage'],
  'sticker-manager': ['v5-sticker-cards', 'sticker-manager'],
  'models': ['v5-model-engine','models','v5-effort-control','v5-model-scopes'],
  'sessions': ['sessions','v5-session-list','v5-session-details','v5-session-editors','v5-session-actions'],
  'market': ['market-developer','v5-extension-capsule','v5-market-browser','v5-market-library','market'],
  'social-v2-proactive-and-groups': ['v5-proactive-groups','v5-owner-status','v5-owner-settings','social-v2-proactive-and-groups','v5-reply-speed'],
  'onboarding-presets-and-doctor': ['onboarding-presets-and-doctor','v5-wake-presets','v5-wake-cards','v5-console-doctor'],
  'persona': ['persona','v5-role-editor','v5-role-composition','v5-role-sharing'],
  'persona-companion-and-pet': ['persona-companion-and-pet','v5-companion-calendar','v5-pet-console'],
  'onboarding': ['v5-connection-guide','v5-channel-setup','onboarding','v5-external-models'],
  'social-v2-addons': ['v5-music-options','v5-trpg-options','v5-fact-check-options','social-v2-addons','v5-tabletop-options'],
  'slang-security': ['slang-security','v5-slang-catalog','v5-access-requests'],
  'douyin': ['v5-douyin-playback','douyin','v5-douyin-controls'],
  'onboarding-wechat': ['onboarding-wechat','v5-whale-launcher'],
  'studio-and-shared-ops': ['studio-and-shared-ops','v5-extension-table','v5-studio-editor','v5-media-archive'],
  'liquid-glass-enhancers': ['v5-glass-selects','v5-glass-popovers','liquid-glass-enhancers'],
  'bilibili': ['v5-bili-accounts','v5-wallpaper-storage','v5-appearance','bilibili'],
  'updater-shared': ['v5-range-motion','v5-update-dialog','v5-wake-settings','updater-shared'],
  'memory': ['memory','v5-memory-admin','v5-memory-profile'],
  'memory-audit-wiki': ['v5-memory-records','v5-memory-recall','v5-memory-links','memory-audit-wiki'],
  };
  const tag = (name: string) => '<script src="/views/' + name + '.js" defer></script>';
  for (const [entry, names] of Object.entries(modules)) {
    const script = tag(entry);
    if (page.split(script).length !== 2) throw Error('控制台缺少唯一入口 ' + entry);
    page = page.replace(script, names.map(tag).join('\n'));
  }
  return page;
}

const formatOutputs = new Set([
  'src/mcp-console-app.js',
  'sidecars/cat_studio/main.mjs',
  'src/bili-client.js',
  'src/client-ls-runner.js',
  'public/views/liquid-glass.js',
  'public/views/memory.js',
  'public/views/social-v2.js',
  'public/views/updater-shared.js',
  'src/bridge/wake-prompt-and-scheduler.js',
  'src/bridge/slang-runtime.js',
  'src/bridge/v2-media-and-voice-actions.js',
  'src/bridge/console-server-runtime.js',
  'src/bridge/v5-console-response.js',
  'src/bridge/config-and-token-guard.js',
  'src/bridge/aux-runtime-wiring.js',
  'public/views/live.js',
  'src/bridge/wake-scheduler-runtime.js',
  'src/bridge/mux-and-notice-runtime.js',
  'src/bridge/qq-send-chain-and-prompt-queue.js',
  'src/bridge/v5-qq-transport.js',
  'src/bridge/v5-qq-session.js',
  'src/bridge/v5-scheduler-proactive.js',
  'src/bridge/v5-wake-context.js',
  'src/bridge/v5-wake-reason.js',
  'src/bridge/v5-wake-services.js',
  'public/views/models.js',
  'public/views/navigation-motion.js',
  'public/views/router.js',
  'public/views/liquid-glass-enhancers.js',
  'src/bridge/incoming-command-and-chat-handler.js',
  'public/views/persona-companion-and-pet.js',
  'public/views/wallpaper-prism.js',
  'src/bridge/lifecycle-and-whale-wiring.js',
  'src/bridge/mux-pending-and-notices.js',
]);
// A renamed helper can otherwise survive incremental builds in the assembled tree.
// Remove only stale, byte-identical compiler outputs in the generated helper directory.
const generated = resolve(target, 'src/v5');
if (existsSync(generated)) {
  for (const entry of readdirSync(generated, { withFileTypes: true })) {
    if (!entry.isFile() || !/^[\w-]+\.m?js$/.test(entry.name) || additions.has('src/v5/' + entry.name))
      continue;
    const emitted = resolve('dist/core/v5', entry.name);
    const output = resolve(generated, entry.name);
    if (existsSync(emitted) && readFileSync(emitted).equals(readFileSync(output))) unlinkSync(output);
  }
}
for (const file of [...outputFiles, ...additions.keys(), ...generatedAssets]) {
  const out = resolve(target, file);
  if (!out.startsWith(target + sep)) throw Error(file);
  mkdirSync(dirname(out), { recursive: true });
  const input =
    additions.get(file) ?? replacements.get(file) ?? resolve(standalone ? 'resources' : 'compat', file);
  const archive = bundled.get(file);
  if (archive && (standalone || file.endsWith('.zip') || bundledChecks.includes(file))) {
    await writeFile(out,archive);
    continue;
  }
  if (file === guideFile) {
    await writeFile(out,developerMarkdownKit(await developerAssets(version),'ts','# 开发需求\n请按使用者在对话中提出的需求开发。'));
  } else if (file === 'public/console.html') {
    const html = readFileSync(input, 'utf8');
    const sidebar = '<script src="/views/sidebar-nav.js" defer></script>';
    if (html.split(sidebar).length !== 2) throw Error('控制台缺少唯一的侧栏入口');
    const prism = '<script src="/views/wallpaper-prism.js" defer></script>';
    if (html.split(prism).length !== 2) throw Error('控制台缺少唯一的壁纸入口');
    const page = html.replace(sidebar, '<script src="/views/v5-sidebar-reorder.js" defer></script>\n' + sidebar);
    const glass = '<script src="/views/liquid-glass.js" defer></script>';
    if (html.split(glass).length !== 2) throw Error('控制台缺少唯一的液态玻璃入口');
    const helpers = ['controls', 'droplets', 'springs', 'surface']
      .map(name => '<script src="/views/v5-glass-' + name + '.js" defer></script>')
      .join('\n');
    const ui = page.replace(prism, '<script src="/views/v5-wallpaper-gallery.js" defer></script>\n' + prism);
    const ops = '<script src="/views/ops-hub.js" defer></script>';
    if (html.split(ops).length !== 2) throw Error('控制台缺少唯一的运维入口');
    const views = ui.replace(ops, '<script src="/views/v5-ops-panels.js" defer></script>\n' + ops);
    const star = '<script src="/views/memory-starmap.js" defer></script>';
    if (html.split(star).length !== 2) throw Error('控制台缺少唯一的星图入口');
    const memory = views.replace(star, '<script src="/views/v5-starmap-controls.js" defer></script>\n' + star);
    const audit = '<script src="/views/memory-audit-wiki.js" defer></script>';
    if (memory.split(audit).length !== 2) throw Error('控制台缺少唯一的记忆审核入口');
    const groups = memory.replace(audit, '<script src="/views/v5-memory-groups.js" defer></script>\n' + audit);
    writeFileSync(out, includeViewModules(groups.replace(glass, helpers + '\n' + glass)));
  } else if (['public/views/market-developer.js','public/views/v5-developer-worker.js'].includes(file)) {
    await writeDeveloperView(input, out, version);
  } else if (/^public\/views\/market(?:-operations|-install)?\.js$/.test(file) ||
    /^public\/views\/v5-glass-(?:droplets|surface)\.js$/.test(file) ||
    (file.startsWith('public/views/v5-') && file.endsWith('.js') && !file.startsWith('public/views/v5-glass-'))) {
    // Classic scripts share top-level names across views. Only shorten local bindings.
    // Preserve property names, global functions and layout text for both Web and MCP.
    const view = await transform(await readFile(input, 'utf8'), {
      sourcefile: file, target: 'esnext', charset: 'utf8', minifyIdentifiers: true,
      minifySyntax: /\/v5-(?:social-|market-|overview-|ops-panels|memory-admin|[\w-]+-options\.)/.test(file),
    });
    await writeFile(out, view.code);
  } else if (file === 'desktop/preload.cjs') {
    // Electron sandbox preload has require, but may have no CommonJS exports object.
    const source = readFileSync(input, 'utf8');
    writeFileSync(out, source.replace('Object.defineProperty(exports, "__esModule", { value: true });', ''));
  } else if (versionedClients.has(file)) {
    writeFileSync(
      out,
      packageClient(file, input).replace(
        /(version: '|agy-hakimi-web-search\/)[0-9A-Za-z.-]+/g,
        (_, prefix: string) => prefix + version,
      ),
    );
  } else if (standalone && file.startsWith('scripts/') && file.endsWith('.mjs')) {
    const code = readFileSync(input, 'utf8').replace(
      /((?:from\s+|import\(\s*)['"](?:\.\.\/)+)core\//g,
      '$1src/',
    );
    writeFileSync(out, code);
  } else if (file === 'src/bridge.js' && replacements.has(file)) {
    writeFileSync(out, formatBridge(readFileSync(input, 'utf8')));
  } else if (formatOutputs.has(file) && (replacements.has(file) || additions.has(file))) {
    const source = readFileSync(input, 'utf8');
    const code = file === 'src/bridge/wake-scheduler-runtime.js' ? bundleWakeScheduler(source) : source;
    writeFileSync(
      out,
      await format(code, {
        parser: 'babel',
        printWidth: file === 'sidecars/cat_studio/main.mjs' ? 180 : 160,
        singleQuote: true,
      }),
    );
  } else copyFileSync(input, out);
  replacements.delete(file);
}
if (replacements.size) throw Error('Missing module: ' + [...replacements.keys()]);
const stamp = target + '/node_modules/.v5-lock';
const digest = createHash('sha256')
  .update(readFileSync(target + '/package-lock.json'))
  .digest('hex');
if (!existsSync(stamp) || readFileSync(stamp, 'utf8') !== digest) {
  const npm = process.env.npm_execpath;
  if (!npm) throw Error('Build with npm run build');
  execFileSync(process.execPath, [npm, 'ci', '--no-audit', '--no-fund'], {
    cwd: target,
    stdio: 'inherit',
  });
  writeFileSync(stamp, digest);
}
// The archived manifest predates Lens. Supply the same locked, browser-free
// dependency in the isolated compatibility build without editing the archive.
if (!standalone) {
  await cp(resolve('node_modules/playwright-core'), resolve(target, 'node_modules/playwright-core'), {recursive:true});
}
verifyPluginRuntimeFiles(target, { includeDeps: true });
if (standalone) {
  writeFileSync(
    'dist/standalone.json',
    JSON.stringify(
      {
        rewritten,
        commonJs: outputFiles.filter((f) => f.endsWith('.cjs')),
        additions: [...additions.keys()],
        generatedAssets,
        omitted: remaining,
        auxiliaryScripts,
        migratedEntries: [...compatPaths],
      },
      null,
      2,
    ),
  );
  console.log(
    'Standalone TypeScript modules:',
    rewritten.length +
      additions.size +
      auxiliaryScripts.length +
      outputFiles.filter((f) => f.endsWith('.cjs')).length,
    'omitted:',
    remaining.length,
  );
}
console.log(version + ' • assembled', outputFiles.length + additions.size + generatedAssets.length, 'runtime files');

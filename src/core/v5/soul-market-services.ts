import { readJsonSafeLocal, computeCardBodyHash } from './soul-market-policy.js';
import { parseRoleFrontmatter } from '../role-card.js';
import { fallbackChannel } from '../runtime-error-telemetry.js';

export { fallbackChannel };

export interface SoulMarketOptions {
  stateDir: string;
  rolesDir: string;
  snapshotsDir: string;
  refImageStore?: ReturnType<typeof import('../ref-image-lib.js').createRefImageStore> | null;
  validateRoleName: (name: string) => string;
  validateRoleContent: (doc: string) => string;
  readRoleContent: (name: string) => string;
  writeRoleContent: (name: string, text: string) => void;
  listRoles: () => string[];
  atomicWriteJson?: (path: string, data: unknown) => void;
  fetchImpl?: (url: string, options: RequestInit) => Promise<Response>;
  log?: (message: string) => void;
}

interface Receipt {
  cardId: string;
  sourceType: string;
  sourceKey: string;
  lang: string;
  version: string;
  adoptedAt: string;
  bodySha256: string;
  avatarFile: string;
  avatarSha256: string;
  author: string;
  license: string;
  avatarCredit: string;
}

export function createLocalRoles(
  { listRoles, readRoleContent }: Pick<SoulMarketOptions, 'listRoles' | 'readRoleContent'>,
  receiptsFile: string,
  atomicWriteJson: NonNullable<SoulMarketOptions['atomicWriteJson']>,
) {
  function loadReceipts() {
    const raw = readJsonSafeLocal<Record<string, Receipt>>(receiptsFile, {});
    return raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  }

  function saveReceipts(map: Record<string, Receipt>) {
    atomicWriteJson(receiptsFile, map);
  }
  function inspectLocalAdoptionState(cardId: string, remoteVersion = '') {
    const receipts = loadReceipts();
    const existingRoles = new Set(typeof listRoles === 'function' ? listRoles() : []);
    for (const [rName, rec] of Object.entries(receipts)) {
      if (!rec || rec.cardId !== cardId) continue;
      if (!existingRoles.has(rName)) continue;
      let locallyModified = false;
      try {
        const raw = readRoleContent(rName);
        const parsed = parseRoleFrontmatter(raw);
        const curBodyHash = computeCardBodyHash(parsed.body);
        if (rec.bodySha256 && curBodyHash !== rec.bodySha256) {
          locallyModified = true;
        }
      } catch (cause) {
        fallbackChannel.publish('soul-market:lookup:inspectLocalAdoptionState.readRoleContent', cause);
      }
      const hasUpdate = Boolean(remoteVersion && rec.version && remoteVersion !== rec.version);
      return {
        adopted: true,
        adoptedRoleName: rName,
        installedLang: rec.lang || '',
        installedVersion: rec.version || '',
        hasUpdate,
        locallyModified,
      };
    }
    return {
      adopted: false,
      adoptedRoleName: '',
      installedLang: '',
      installedVersion: '',
      hasUpdate: false,
      locallyModified: false,
    };
  }
  function suggestUniqueCopyName(baseName: string) {
    const existing = new Set(typeof listRoles === 'function' ? listRoles() : []);
    for (let i = 2; i <= 50; i += 1) {
      const candidate = `${baseName.slice(0, 34)}-${i}`;
      if (!existing.has(candidate)) return candidate;
    }
    return `${baseName.slice(0, 30)}-${Date.now().toString(36).slice(-4)}`;
  }
  return { loadReceipts, saveReceipts, inspectLocalAdoptionState, suggestUniqueCopyName };
}

export type LocalRoles = ReturnType<typeof createLocalRoles>;

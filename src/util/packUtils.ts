import * as fs from 'fs';
import * as path from 'path';

export enum PackType {
  BEHAVIOR = 'BEHAVIOR',
  RESOURCE = 'RESOURCE',
}

export interface PackInfo {
  type: PackType;
  uuid: string;
  version: number[];
  path: string;
}

export type PackMap = Map<PackType, PackInfo[]>;

/**
 * Scan a directory up to depth 2 for manifest.json files and collect behavior/resource packs.
 * Returns true if at least one valid pack was found.
 */
export function parsePack(rootDir: string, packMap: PackMap): boolean {
  if (!fs.existsSync(rootDir)) {
    return false;
  }

  let foundPack = false;
  const candidateDirs: string[] = [];

  collectDirsUpToDepth(rootDir, 2, candidateDirs);

  for (const dir of candidateDirs) {
    const manifestPath = path.join(dir, 'manifest.json');
    if (fs.existsSync(manifestPath) && fs.statSync(manifestPath).isFile()) {
      const info = parseManifest(manifestPath);
      if (info) {
        const list = packMap.get(info.type) ?? [];
        if (!list.some((existing) => existing.uuid === info.uuid)) {
          list.push(info);
          packMap.set(info.type, list);
        }
        foundPack = true;
      }
    }
  }

  return foundPack;
}

function collectDirsUpToDepth(dir: string, maxDepth: number, acc: string[], currentDepth = 0): void {
  acc.push(dir);
  if (currentDepth >= maxDepth) {
    return;
  }
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    if (!entry.isDirectory()) {
      continue;
    }
    // Skip heavy/irrelevant hidden or build directories
    if (entry.name.startsWith('.') || entry.name === 'node_modules' || entry.name === '__pycache__') {
      continue;
    }
    collectDirsUpToDepth(path.join(dir, entry.name), maxDepth, acc, currentDepth + 1);
  }
}

export function parseManifest(manifestPath: string): PackInfo | null {
  try {
    const raw = fs.readFileSync(manifestPath, 'utf8');
    // Strip UTF-8 BOM if present
    const cleaned = raw.charCodeAt(0) === 0xfeff ? raw.slice(1) : raw;
    const json = JSON.parse(cleaned) as {
      header?: { uuid?: string; version?: unknown };
      modules?: Array<{ type?: string }>;
    };

    const uuid = json.header?.uuid;
    if (!uuid || typeof uuid !== 'string') {
      return null;
    }

    let version: number[] = [1, 0, 0];
    if (Array.isArray(json.header?.version)) {
      version = json.header.version
        .map((n) => Number(n))
        .filter((n) => Number.isFinite(n));
    } else if (typeof json.header?.version === 'string') {
      version = json.header.version
        .split('.')
        .map((n) => parseInt(n, 10))
        .filter((n) => Number.isFinite(n));
    }

    let packType: PackType | null = null;
    if (Array.isArray(json.modules)) {
      for (const mod of json.modules) {
        if (mod.type === 'data') {
          packType = PackType.BEHAVIOR;
        } else if (mod.type === 'resources') {
          packType = PackType.RESOURCE;
        }
      }
    }

    if (!packType) {
      return null;
    }

    return {
      type: packType,
      uuid,
      version: version.length >= 3 ? version.slice(0, 3) : [1, 0, 0],
      path: path.dirname(manifestPath),
    };
  } catch {
    return null;
  }
}

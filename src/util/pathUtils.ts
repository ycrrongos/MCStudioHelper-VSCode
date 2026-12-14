import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

export function appDataDir(): string | null {
  const env = process.env.APPDATA;
  if (env && env.trim().length > 0 && isDirectory(env)) {
    return env;
  }

  if (process.platform === 'win32') {
    const home = os.homedir();
    if (home) {
      const fallback = path.join(home, 'AppData', 'Roaming');
      if (isDirectory(fallback)) {
        return fallback;
      }
    }
  }

  return null;
}

export function mcDir(): string | null {
  const appData = appDataDir();
  if (!appData) {
    return null;
  }
  const dir = path.join(appData, 'MinecraftPE_Netease');
  return isDirectory(dir) ? dir : null;
}

export function gameDir(): string | null {
  const mc = mcDir();
  if (!mc) {
    return null;
  }
  const dir = path.join(mc, 'games', 'com.netease');
  return isDirectory(dir) ? dir : null;
}

export function worldsDir(): string | null {
  const mc = mcDir();
  if (!mc) {
    return null;
  }
  const dir = path.join(mc, 'minecraftWorlds');
  if (!fs.existsSync(dir)) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      return null;
    }
  }
  return isDirectory(dir) ? dir : null;
}

export function behaviorPacksDir(): string | null {
  const game = gameDir();
  if (!game) {
    return null;
  }
  const dir = path.join(game, 'behavior_packs');
  if (!fs.existsSync(dir)) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      return null;
    }
  }
  return isDirectory(dir) ? dir : null;
}

export function resourcePacksDir(): string | null {
  const game = gameDir();
  if (!game) {
    return null;
  }
  const dir = path.join(game, 'resource_packs');
  if (!fs.existsSync(dir)) {
    try {
      fs.mkdirSync(dir, { recursive: true });
    } catch {
      return null;
    }
  }
  return isDirectory(dir) ? dir : null;
}

function isDirectory(p: string): boolean {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

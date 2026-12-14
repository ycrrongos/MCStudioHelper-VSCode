import * as cp from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

/**
 * Scan all Windows drives for NetEase MC Studio developer game executables.
 * Matches: <Drive>:\MCStudioDownload\game\MinecraftPE_Netease\<version>\Minecraft.Windows.exe
 */
export function findMinecraftExecutables(): string[] {
  const results: string[] = [];
  if (process.platform !== 'win32') {
    return results;
  }

  for (let code = 67; code <= 90; code++) {
    const drive = `${String.fromCharCode(code)}:\\`;
    const basePath = path.join(drive, 'MCStudioDownload', 'game', 'MinecraftPE_Netease');
    if (!fs.existsSync(basePath)) {
      continue;
    }
    try {
      const entries = fs.readdirSync(basePath, { withFileTypes: true });
      for (const entry of entries) {
        if (!entry.isDirectory()) {
          continue;
        }
        const exePath = path.join(basePath, entry.name, 'Minecraft.Windows.exe');
        if (fs.existsSync(exePath) && fs.statSync(exePath).isFile()) {
          results.push(path.resolve(exePath));
        }
      }
    } catch {
      // Skip inaccessible drives
    }
  }

  // Sort descending so newer versions appear first
  return results.sort((a, b) => b.localeCompare(a));
}

/**
 * Remove all existing symbolic links / directory junctions inside a pack directory.
 */
export function removeSymlinks(dir: string | null): void {
  if (!dir || !fs.existsSync(dir)) {
    return;
  }
  let entries: string[];
  try {
    entries = fs.readdirSync(dir);
  } catch {
    return;
  }

  for (const name of entries) {
    const fullPath = path.join(dir, name);
    try {
      const stat = fs.lstatSync(fullPath);
      if (stat.isSymbolicLink()) {
        fs.unlinkSync(fullPath);
      }
    } catch {
      // Ignore individual cleanup errors
    }
  }
}

/**
 * Create a directory symlink (or junction).
 * Returns false if Windows UAC privilege elevation is required.
 */
export function createSymlink(target: string, link: string): boolean {
  const resolvedTarget = path.resolve(target);
  const resolvedLink = path.resolve(link);

  try {
    if (fs.existsSync(resolvedLink)) {
      const lstat = fs.lstatSync(resolvedLink);
      if (lstat.isSymbolicLink()) {
        try {
          if (path.resolve(fs.realpathSync(resolvedLink)).toLowerCase() === resolvedTarget.toLowerCase()) {
            return true;
          }
        } catch {
          // Broken symlink, remove and recreate
        }
        fs.unlinkSync(resolvedLink);
      } else {
        // Exists and is not a symlink — do not overwrite user directory
        return true;
      }
    }
  } catch {
    // lstat failed -> proceed to create
  }

  try {
    fs.symlinkSync(resolvedTarget, resolvedLink, 'dir');
    return true;
  } catch (err: unknown) {
    const nodeErr = err as NodeJS.ErrnoException;
    if (process.platform === 'win32' && (nodeErr.code === 'EPERM' || nodeErr.code === 'EACCES')) {
      // Fallback: try NTFS junction first (works without elevation on Windows)
      try {
        fs.symlinkSync(resolvedTarget, resolvedLink, 'junction');
        return true;
      } catch {
        return false;
      }
    }
    throw err;
  }
}

/**
 * Batch-create directory symlinks via PowerShell UAC elevation (mirrors MCStudioHelper commit e0e5a6e).
 */
export function sudoCreateSymlinks(targetToLinks: Array<[string, string]>): void {
  if (targetToLinks.length === 0) {
    return;
  }
  if (process.platform !== 'win32') {
    throw new Error('仅在 Windows 平台支持 UAC 提权创建符号链接');
  }

  const lines = ['@echo off'];
  for (const [target, link] of targetToLinks) {
    lines.push(`mklink /D "${path.resolve(link)}" "${path.resolve(target)}"`);
  }

  const tempBat = path.join(os.tmpdir(), `mcshelper_${Date.now()}.bat`);
  fs.writeFileSync(tempBat, lines.join('\r\n'), 'utf8');

  try {
    const psArgs = `Start-Process -FilePath '${tempBat.replace(/'/g, "''")}' -Verb RunAs -Wait`;
    const res = cp.spawnSync('powershell', ['-NoProfile', '-Command', psArgs], {
      windowsHide: true,
      encoding: 'utf8',
    });
    if (res.status !== 0) {
      throw new Error(`无法通过 UAC 提权创建符号链接 (exitCode=${res.status}): ${res.stderr || ''}`);
    }
  } finally {
    try {
      fs.unlinkSync(tempBat);
    } catch {
      // Ignore cleanup failure
    }
  }
}

/**
 * Recursively copy a directory (force overwrite), used to deploy the bundled debug test mod.
 */
export function copyDirForce(sourceDir: string, targetDir: string): void {
  if (!fs.existsSync(sourceDir)) {
    throw new Error(`源资源目录不存在：${sourceDir}`);
  }
  fs.mkdirSync(targetDir, { recursive: true });
  const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
  for (const entry of entries) {
    const src = path.join(sourceDir, entry.name);
    const dst = path.join(targetDir, entry.name);
    if (entry.isDirectory()) {
      copyDirForce(src, dst);
    } else if (entry.isFile()) {
      fs.copyFileSync(src, dst);
    }
  }
}

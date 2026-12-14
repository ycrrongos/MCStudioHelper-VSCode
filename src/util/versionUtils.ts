const VERSION_REGEX = /MinecraftPE_Netease[\\/](\d+\.\d+\.\d+\.\d+)[\\/]Minecraft\.Windows\.exe$/i;

/**
 * NetEase MC Studio >= 3.7.0.222545 bundles ptvsd / DAP support when launched with
 * debug_ip=127.0.0.1 debug_port=5678.
 */
export function canSupportBreakpointDebug(launcherPath?: string | null): boolean {
  if (!launcherPath) {
    return false;
  }
  const match = VERSION_REGEX.exec(launcherPath);
  if (!match) {
    return false;
  }
  const parts = match[1].split('.').map((n) => parseInt(n, 10));
  if (parts.length < 4 || parts.some((n) => Number.isNaN(n))) {
    return false;
  }
  const [major, minor, patch, build] = parts;
  return (
    major > 3 ||
    (major === 3 && minor > 7) ||
    (major === 3 && minor === 7 && patch > 0) ||
    (major === 3 && minor === 7 && patch === 0 && build >= 222545)
  );
}

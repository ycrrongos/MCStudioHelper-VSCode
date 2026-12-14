import * as fs from 'fs';
import * as path from 'path';
import {
  GAME_MODE_CODE,
  LEVEL_TYPE_CODE,
  MCRunOptions,
} from '../options/types';
import {
  createDefaultLevelDat,
  nbtByte,
  nbtInt,
  nbtLong,
  nbtString,
  readLevelDat,
  writeLevelDat,
} from '../util/bedrockNbt';
import {
  copyDirForce,
  createSymlink,
  removeSymlinks,
  sudoCreateSymlinks,
} from '../util/fileUtils';
import { PackMap, PackType, parsePack } from '../util/packUtils';
import {
  behaviorPacksDir,
  resourcePacksDir,
  worldsDir,
} from '../util/pathUtils';
import { canSupportBreakpointDebug } from '../util/versionUtils';

export const TEST_MOD_DIR_NAME = '183b0dc7-ae4a-48fb-800d-9d68f7162e7e';

export interface LaunchPlan {
  exePath: string;
  args: string[];
  env: Record<string, string>;
  worldFolderPath: string;
  supportsBreakpointDebug: boolean;
  debugPort: number;
}

function parseSeedBigInt(seedStr: string): bigint {
  const trimmed = seedStr.trim();
  if (/^-?\d+$/.test(trimmed)) {
    try {
      const val = BigInt(trimmed);
      const minInt64 = -(1n << 63n);
      const maxInt64 = (1n << 63n) - 1n;
      if (val >= minInt64 && val <= maxInt64) {
        return val;
      }
    } catch {
      // Fallback to hash
    }
  }
  // Deterministic 64-bit hash fallback if user typed a text seed
  let hash = 0n;
  for (let i = 0; i < trimmed.length; i++) {
    hash = BigInt.asIntN(64, hash * 31n + BigInt(trimmed.charCodeAt(i)));
  }
  return hash;
}

export function prepareLaunchPlan(
  projectPath: string,
  projectName: string,
  extensionPath: string,
  options: MCRunOptions,
  ipcPort?: number
): LaunchPlan {
  // 1. Validate game executable
  const gamePath = options.gameExecutablePath?.trim();
  if (
    !gamePath ||
    !fs.existsSync(gamePath) ||
    !fs.statSync(gamePath).isFile() ||
    path.extname(gamePath).toLowerCase() !== '.exe'
  ) {
    throw new Error(`启动程序路径错误：${gamePath || '(未配置)'}`);
  }

  // 2. Clean old symlinks in behavior_packs and resource_packs
  const behDir = behaviorPacksDir();
  const resDir = resourcePacksDir();
  if (!behDir || !resDir) {
    throw new Error(
      '未找到网易我的世界目录 (%APPDATA%\\MinecraftPE_Netease\\games\\com.netease)，请先至少启动过一次 MC Studio 开发者游戏。'
    );
  }
  removeSymlinks(behDir);
  removeSymlinks(resDir);

  // 3. Parse current workspace packs + includedModDirs
  const packMaps: PackMap = new Map();
  const projectFound = parsePack(projectPath, packMaps);
  if (!projectFound) {
    throw new Error('当前项目不包含有效的资源包或行为包（未找到包含有效 manifest.json 的目录）');
  }

  for (const extraDir of options.includedModDirs) {
    if (!extraDir || !extraDir.trim()) {
      continue;
    }
    const found = parsePack(extraDir, packMaps);
    if (!found) {
      throw new Error(`目录 "${extraDir}" 不包含有效的资源包或行为包`);
    }
  }

  // 4. Create symlinks (batch UAC elevation on Windows if needed)
  const sudoRequiredSymlinks: Array<[string, string]> = [];
  for (const [type, packList] of packMaps.entries()) {
    const targetDir = type === PackType.BEHAVIOR ? behDir : resDir;
    for (const pack of packList) {
      const linkPath = path.join(targetDir, pack.uuid);
      if (!createSymlink(pack.path, linkPath)) {
        sudoRequiredSymlinks.push([pack.path, linkPath]);
      }
    }
  }

  if (sudoRequiredSymlinks.length > 0) {
    sudoCreateSymlinks(sudoRequiredSymlinks);
  }

  // 5. Deploy bundled debug test mod (force overwrite) and register it
  const testModSource = path.join(extensionPath, 'resources', 'data', 'include_test_mod');
  const testModTarget = path.join(behDir, TEST_MOD_DIR_NAME);
  if (fs.existsSync(testModSource)) {
    copyDirForce(testModSource, testModTarget);
    parsePack(testModTarget, packMaps);
  }

  // 6. Prepare world folder and level.dat
  const allWorldsDir = worldsDir();
  if (!allWorldsDir) {
    throw new Error('存档文件夹路径获取失败 (%APPDATA%\\MinecraftPE_Netease\\minecraftWorlds)');
  }
  const worldFolderPath = path.join(allWorldsDir, options.worldFolderName);
  fs.mkdirSync(worldFolderPath, { recursive: true });

  const seedBigInt = parseSeedBigInt(options.worldSeed);
  const levelDatPath = path.join(worldFolderPath, 'level.dat');
  let levelData = fs.existsSync(levelDatPath)
    ? readLevelDat(levelDatPath)
    : createDefaultLevelDat(projectName, seedBigInt);

  const root = levelData.root;
  root.set('LastPlayed', nbtLong(BigInt(Math.floor(Date.now() / 1000))));
  root.set('LevelName', nbtString(projectName));
  root.set('RandomSeed', nbtLong(seedBigInt));
  root.set('GameType', nbtInt(GAME_MODE_CODE[options.gameMode]));
  root.set('Generator', nbtInt(LEVEL_TYPE_CODE[options.levelType]));
  root.set('cheatsEnabled', nbtByte(options.enableCheats));
  root.set('keepInventory', nbtByte(options.keepInventory));
  root.set('dodaylightcycle', nbtByte(options.doDaylightCycle));
  root.set('doweathercycle', nbtByte(options.doWeatherCycle));

  writeLevelDat(levelDatPath, levelData);

  // 7. Write world_behavior_packs.json & world_resource_packs.json
  const behManifest = (packMaps.get(PackType.BEHAVIOR) ?? []).map((p) => ({
    pack_id: p.uuid,
    version: p.version,
  }));
  const resManifest = (packMaps.get(PackType.RESOURCE) ?? []).map((p) => ({
    pack_id: p.uuid,
    version: p.version,
  }));

  fs.writeFileSync(
    path.join(worldFolderPath, 'world_behavior_packs.json'),
    JSON.stringify(behManifest, null, 2),
    'utf8'
  );
  fs.writeFileSync(
    path.join(worldFolderPath, 'world_resource_packs.json'),
    JSON.stringify(resManifest, null, 2),
    'utf8'
  );

  // 8. Write launch_config.cppconfig
  const launchConfigPath = path.join(worldFolderPath, 'launch_config.cppconfig');
  const launchConfig = {
    world_info: {
      level_id: options.worldFolderName,
    },
    room_info: {},
    player_info: {
      urs: '',
      user_id: 0,
      user_name: options.userName || 'DevOps',
    },
    skin_info: {
      slim: false,
      skin: path.join(path.dirname(gamePath), 'data', 'skin_packs', 'vanilla', 'steve.png'),
    },
  };
  fs.writeFileSync(launchConfigPath, JSON.stringify(launchConfig), 'utf8');

  // 9. Build debug mod environment variables (matches MCStudioHelper Config.py)
  const debugOptions = JSON.stringify({
    reload_key: options.reloadKey,
    reload_world_key: options.reloadWorldKey,
    reload_addon_key: '',
    reload_shaders_key: '',
    reload_key_global: options.reloadKeyGlobal,
  });

  const projectPosixPath = path.resolve(projectPath).replace(/\\/g, '/');
  const targetModDirs = JSON.stringify([projectPosixPath]);

  const env: Record<string, string> = {
    MCS_HELPER_DEBUG_OPTIONS: debugOptions,
    MCS_HELPER_TARGET_MOD_DIRS: targetModDirs,
  };
  if (ipcPort && ipcPort > 0) {
    env.MCDEV_DEBUG_IPC_PORT = String(ipcPort);
  }

  // 10. Build CLI args & DAP debug params
  const args: string[] = [`config=${path.resolve(launchConfigPath)}`];
  const supportsDebug = canSupportBreakpointDebug(gamePath);
  const debugPort = options.debugPort || 5678;
  if (supportsDebug) {
    args.push('debug_ip=127.0.0.1', `debug_port=${debugPort}`);
  }

  return {
    exePath: path.resolve(gamePath),
    args,
    env,
    worldFolderPath,
    supportsBreakpointDebug: supportsDebug,
    debugPort,
  };
}

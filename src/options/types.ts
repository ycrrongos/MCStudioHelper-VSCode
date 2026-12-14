export type LogLevel = 'NORMAL' | 'VERBOSE';

export type GameMode = 'SURVIVAL' | 'CREATIVE';

export type LevelType = 'DEFAULT' | 'FLAT';

export const GAME_MODE_CODE: Record<GameMode, number> = {
  SURVIVAL: 0,
  CREATIVE: 1,
};

export const GAME_MODE_LABEL: Record<GameMode, string> = {
  SURVIVAL: '生存模式',
  CREATIVE: '创造模式',
};

export const LEVEL_TYPE_CODE: Record<LevelType, number> = {
  DEFAULT: 1,
  FLAT: 2,
};

export const LEVEL_TYPE_LABEL: Record<LevelType, string> = {
  DEFAULT: '默认',
  FLAT: '超平坦',
};

export const LOG_LEVEL_LABEL: Record<LogLevel, string> = {
  NORMAL: '默认',
  VERBOSE: '全部',
};

export interface MCRunOptions {
  gameExecutablePath: string;
  logLevel: LogLevel;
  includedModDirs: string[];
  worldFolderName: string;
  worldSeed: string;
  userName: string;
  gameMode: GameMode;
  levelType: LevelType;
  enableCheats: boolean;
  keepInventory: boolean;
  doDaylightCycle: boolean;
  doWeatherCycle: boolean;
  debugPort: number;
  reloadKey: number;
  reloadWorldKey: number;
  reloadKeyGlobal: boolean;
}

export interface WorldConfigState extends MCRunOptions {
  worldFullPath: string;
  worldExists: boolean;
  detectedExecutables: string[];
  supportsBreakpointDebug: boolean;
}

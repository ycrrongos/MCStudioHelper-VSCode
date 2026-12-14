import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { MCErrorLinkProvider } from './log/errorLinkProvider';
import { MCProcessTerminal } from './log/mcProcessTerminal';
import { GameMode, LevelType, LogLevel, MCRunOptions, WorldConfigState } from './options/types';
import { prepareLaunchPlan } from './run/configRunTask';
import { ConfigController, ConfigWebviewProvider } from './ui/configWebviewProvider';
import { findMinecraftExecutables } from './util/fileUtils';
import { worldsDir } from './util/pathUtils';
import { canSupportBreakpointDebug } from './util/versionUtils';

let activeTerminal: vscode.Terminal | undefined;
let activePty: MCProcessTerminal | undefined;
let cachedDetectedExes: string[] | undefined;

function randomInt64Seed(): string {
  const buf = crypto.randomBytes(8);
  return buf.readBigInt64LE(0).toString();
}

function getConfigTarget(): vscode.ConfigurationTarget {
  return vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0
    ? vscode.ConfigurationTarget.Workspace
    : vscode.ConfigurationTarget.Global;
}

function readOptions(): MCRunOptions {
  const cfg = vscode.workspace.getConfiguration('mcstudioHelper');
  let gameExecutablePath = cfg.get<string>('gameExecutablePath', '').trim();
  if (!gameExecutablePath) {
    if (!cachedDetectedExes) {
      cachedDetectedExes = findMinecraftExecutables();
    }
    if (cachedDetectedExes.length > 0) {
      gameExecutablePath = cachedDetectedExes[0];
    }
  }

  let worldFolderName = cfg.get<string>('worldFolderName', '').trim();
  if (!worldFolderName) {
    worldFolderName = crypto.randomUUID();
    void cfg.update('worldFolderName', worldFolderName, getConfigTarget());
  }

  let worldSeed = cfg.get<string>('worldSeed', '').trim();
  if (!worldSeed) {
    worldSeed = randomInt64Seed();
    void cfg.update('worldSeed', worldSeed, getConfigTarget());
  }

  return {
    gameExecutablePath,
    logLevel: cfg.get<LogLevel>('logLevel', 'NORMAL'),
    includedModDirs: cfg.get<string[]>('includedModDirs', []),
    worldFolderName,
    worldSeed,
    userName: cfg.get<string>('userName', 'DevOps') || 'DevOps',
    gameMode: cfg.get<GameMode>('gameMode', 'CREATIVE'),
    levelType: cfg.get<LevelType>('levelType', 'DEFAULT'),
    enableCheats: cfg.get<boolean>('enableCheats', true),
    keepInventory: cfg.get<boolean>('keepInventory', false),
    doDaylightCycle: cfg.get<boolean>('doDaylightCycle', true),
    doWeatherCycle: cfg.get<boolean>('doWeatherCycle', true),
    debugPort: cfg.get<number>('debugPort', 5678),
    reloadKey: cfg.get<number>('reloadKey', 82),
    reloadWorldKey: cfg.get<number>('reloadWorldKey', 96),
    reloadKeyGlobal: cfg.get<boolean>('reloadKeyGlobal', false),
  };
}

async function writeOptions(partial: Partial<MCRunOptions>): Promise<void> {
  const cfg = vscode.workspace.getConfiguration('mcstudioHelper');
  const target = getConfigTarget();
  for (const [key, value] of Object.entries(partial)) {
    if (value !== undefined) {
      await cfg.update(key, value, target);
    }
  }
}

function buildState(): WorldConfigState {
  const opts = readOptions();
  if (!cachedDetectedExes) {
    cachedDetectedExes = findMinecraftExecutables();
  }
  const wDir = worldsDir();
  const worldFullPath = wDir ? path.join(wDir, opts.worldFolderName) : '';
  const worldExists = Boolean(worldFullPath && fs.existsSync(worldFullPath));

  return {
    ...opts,
    worldFullPath,
    worldExists,
    detectedExecutables: cachedDetectedExes,
    supportsBreakpointDebug: canSupportBreakpointDebug(opts.gameExecutablePath),
  };
}

async function attachPythonDebugger(debugPort: number): Promise<void> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  const hasDebugpy = Boolean(vscode.extensions.getExtension('ms-python.debugpy'));
  const hasPython = Boolean(vscode.extensions.getExtension('ms-python.python'));

  if (!hasDebugpy && !hasPython) {
    vscode.window.showWarningMessage(
      '未检测到 VS Code Python 调试扩展 (ms-python.debugpy / ms-python.python)，请先安装 Python 扩展后再使用断点调试。'
    );
    return;
  }

  const debugType = hasDebugpy ? 'debugpy' : 'python';
  const config: vscode.DebugConfiguration = {
    name: `MC Studio Helper Attach (127.0.0.1:${debugPort})`,
    type: debugType,
    request: 'attach',
    connect: {
      host: '127.0.0.1',
      port: debugPort,
    },
    justMyCode: false,
  };

  if (folder) {
    config.pathMappings = [
      {
        localRoot: folder.uri.fsPath,
        remoteRoot: '.',
      },
    ];
  }

  await vscode.debug.startDebugging(folder, config);
}

export function activate(context: vscode.ExtensionContext): void {
  const statusBarRun = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 100);
  statusBarRun.command = 'mcstudio-helper.run';
  statusBarRun.text = '$(play) MC Studio';
  statusBarRun.tooltip = '运行网易我的世界开发包';
  statusBarRun.show();

  const statusBarReload = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 99);
  statusBarReload.command = 'mcstudio-helper.hotReload';
  statusBarReload.text = '$(refresh) 热重载';
  statusBarReload.tooltip = '向运行中的网易我的世界发送脚本热重载指令';

  const updateStatusBar = () => {
    const running = Boolean(activePty?.isRunning());
    if (running) {
      statusBarRun.text = '$(debug-stop) 停止 MC';
      statusBarRun.command = 'mcstudio-helper.stop';
      statusBarRun.tooltip = '停止正在运行的网易我的世界';
      statusBarReload.show();
    } else {
      statusBarRun.text = '$(play) MC Studio';
      statusBarRun.command = 'mcstudio-helper.run';
      statusBarRun.tooltip = '运行网易我的世界开发包';
      statusBarReload.hide();
    }
  };

  let webviewProvider: ConfigWebviewProvider | undefined;

  const runGame = async (withDebug: boolean, overrides?: Partial<MCRunOptions>): Promise<void> => {
    const folder = vscode.workspace.workspaceFolders?.[0];
    if (!folder) {
      vscode.window.showErrorMessage('请先在 VS Code 中打开网易我的世界组件项目文件夹。');
      return;
    }

    const options: MCRunOptions = {
      ...readOptions(),
      ...(overrides ?? {}),
    };

    if (!options.gameExecutablePath) {
      vscode.window.showErrorMessage(
        '未找到启动程序路径，请在侧边栏“MC Studio Helper”中配置 Minecraft.Windows.exe 路径。'
      );
      return;
    }

    // Stop any previous running instance
    if (activePty?.isRunning()) {
      activePty.stop();
    }
    activeTerminal?.dispose();

    try {
      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: 'MC Studio Helper: 正在准备运行环境...',
          cancellable: false,
        },
        async () => {
          // Prepare a placeholder terminal to obtain an ephemeral IPC port before writing launch env
          const tempPlan = prepareLaunchPlan(
            folder.uri.fsPath,
            folder.name,
            context.extensionPath,
            options
          );

          const pty = new MCProcessTerminal(tempPlan, options, () => {
            updateStatusBar();
            webviewProvider?.refresh();
          });
          const ipcPort = await pty.startIpcServer();
          if (ipcPort > 0) {
            tempPlan.env.MCDEV_DEBUG_IPC_PORT = String(ipcPort);
          }

          activePty = pty;
          activeTerminal = vscode.window.createTerminal({
            name: 'MC Studio Helper',
            pty,
          });
          activeTerminal.show(true);
          updateStatusBar();
          webviewProvider?.refresh();

          if (withDebug) {
            if (!tempPlan.supportsBreakpointDebug) {
              vscode.window.showWarningMessage(
                '当前启动器版本低于 3.7.0.222545，无法自动附加 Python 断点调试。'
              );
            } else {
              // Wait briefly for the game's embedded ptvsd/DAP server to listen on debugPort
              setTimeout(() => {
                if (activePty?.isRunning()) {
                  void attachPythonDebugger(tempPlan.debugPort);
                }
              }, 4000);
            }
          }
        }
      );
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      vscode.window.showErrorMessage(`启动失败：${message}`);
      updateStatusBar();
      webviewProvider?.refresh();
    }
  };

  const controller: ConfigController = {
    getState: () => buildState(),
    updateOptions: async (partial) => {
      await writeOptions(partial);
      return buildState();
    },
    browseGameExecutable: async () => {
      const picked = await vscode.window.showOpenDialog({
        title: '选择网易开发者游戏启动器 (Minecraft.Windows.exe)',
        canSelectMany: false,
        filters: { 可执行程序: ['exe'] },
      });
      if (picked && picked.length > 0) {
        await writeOptions({ gameExecutablePath: picked[0].fsPath });
      }
      return buildState();
    },
    addIncludedModDirs: async () => {
      const picked = await vscode.window.showOpenDialog({
        title: '选择要同时加载的组件目录',
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: true,
      });
      if (picked && picked.length > 0) {
        const current = new Set(readOptions().includedModDirs);
        for (const uri of picked) {
          current.add(uri.fsPath);
        }
        await writeOptions({ includedModDirs: Array.from(current) });
      }
      return buildState();
    },
    removeIncludedModDir: async (dir) => {
      const filtered = readOptions().includedModDirs.filter((d) => d !== dir);
      await writeOptions({ includedModDirs: filtered });
      return buildState();
    },
    openWorldFolder: async () => {
      const state = buildState();
      if (!state.worldFullPath || !state.worldExists) {
        vscode.window.showInformationMessage('当前存档目录尚未创建，请先运行一次游戏。');
        return;
      }
      await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(state.worldFullPath));
    },
    deleteWorldFolder: async () => {
      const state = buildState();
      if (!state.worldFullPath || !state.worldExists) {
        vscode.window.showInformationMessage('当前存档目录不存在。');
        return state;
      }
      const confirm = await vscode.window.showWarningMessage(
        `确定要将存档 "${path.basename(state.worldFullPath)}" 移动至回收站吗？`,
        { modal: true },
        '删除'
      );
      if (confirm === '删除') {
        await vscode.workspace.fs.delete(vscode.Uri.file(state.worldFullPath), {
          recursive: true,
          useTrash: true,
        });
        vscode.window.showInformationMessage('存档已移动至回收站。');
      }
      return buildState();
    },
    regenerateWorld: async () => {
      await writeOptions({
        worldFolderName: crypto.randomUUID(),
        worldSeed: randomInt64Seed(),
      });
      return buildState();
    },
    runGame: (withDebug) => runGame(withDebug),
    stopGame: () => {
      activePty?.stop();
      updateStatusBar();
    },
    triggerHotReload: () => {
      if (!activePty || !activePty.isRunning()) {
        vscode.window.showWarningMessage('当前没有运行中的游戏进程。');
        return;
      }
      if (!activePty.triggerHotReload()) {
        vscode.window.showWarningMessage(
          '游戏 IPC 客户端尚未连接（请等待进入世界后重试，或在游戏内按 R 键热重载）。'
        );
      }
    },
    attachDebugger: async () => {
      const opts = readOptions();
      await attachPythonDebugger(opts.debugPort);
    },
    isGameRunning: () => Boolean(activePty?.isRunning()),
  };

  webviewProvider = new ConfigWebviewProvider(controller);

  context.subscriptions.push(
    statusBarRun,
    statusBarReload,
    vscode.window.registerWebviewViewProvider(ConfigWebviewProvider.viewType, webviewProvider),
    vscode.window.registerTerminalLinkProvider(new MCErrorLinkProvider()),
    vscode.commands.registerCommand('mcstudio-helper.run', () => controller.runGame(false)),
    vscode.commands.registerCommand('mcstudio-helper.debug', () => controller.runGame(true)),
    vscode.commands.registerCommand('mcstudio-helper.stop', () => {
      controller.stopGame();
      webviewProvider?.refresh();
    }),
    vscode.commands.registerCommand('mcstudio-helper.hotReload', () => controller.triggerHotReload()),
    vscode.commands.registerCommand('mcstudio-helper.attachDebug', () => controller.attachDebugger()),
    vscode.commands.registerCommand('mcstudio-helper.openWorldFolder', () => controller.openWorldFolder()),
    vscode.commands.registerCommand('mcstudio-helper.deleteWorldFolder', async () => {
      await controller.deleteWorldFolder();
      webviewProvider?.refresh();
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('mcstudioHelper')) {
        webviewProvider?.refresh();
      }
    }),
    vscode.debug.registerDebugConfigurationProvider('mcstudio-helper', {
      resolveDebugConfiguration: async (_folder, config) => {
        const overrides: Partial<MCRunOptions> = {};
        if (typeof config.gameExecutablePath === 'string' && config.gameExecutablePath.trim()) {
          overrides.gameExecutablePath = config.gameExecutablePath.trim();
        }
        if (config.logLevel === 'NORMAL' || config.logLevel === 'VERBOSE') {
          overrides.logLevel = config.logLevel;
        }
        const attach = config.attachDebugger !== false;
        await runGame(attach, overrides);
        // Return undefined because the actual DAP session is started via attachPythonDebugger
        return undefined;
      },
    })
  );
}

export function deactivate(): void {
  activePty?.stop();
  activeTerminal?.dispose();
}

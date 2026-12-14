import * as vscode from 'vscode';
import { MCRunOptions, WorldConfigState } from '../options/types';

export interface ConfigController {
  getState(): WorldConfigState;
  updateOptions(partial: Partial<MCRunOptions>): Promise<WorldConfigState>;
  browseGameExecutable(): Promise<WorldConfigState>;
  addIncludedModDirs(): Promise<WorldConfigState>;
  removeIncludedModDir(dir: string): Promise<WorldConfigState>;
  openWorldFolder(): Promise<void>;
  deleteWorldFolder(): Promise<WorldConfigState>;
  regenerateWorld(): Promise<WorldConfigState>;
  runGame(withDebug: boolean): Promise<void>;
  stopGame(): void;
  triggerHotReload(): void;
  attachDebugger(): Promise<void>;
  isGameRunning(): boolean;
}

export class ConfigWebviewProvider implements vscode.WebviewViewProvider {
  public static readonly viewType = 'mcstudio-helper.configView';
  private view: vscode.WebviewView | undefined;

  constructor(private readonly controller: ConfigController) {}

  public resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
    };

    webviewView.webview.html = this.getHtml();

    webviewView.webview.onDidReceiveMessage(async (msg: { type: string; payload?: unknown }) => {
      switch (msg.type) {
        case 'ready':
          this.refresh();
          break;
        case 'updateOptions':
          if (msg.payload && typeof msg.payload === 'object') {
            await this.controller.updateOptions(msg.payload as Partial<MCRunOptions>);
            this.refresh();
          }
          break;
        case 'browseExe':
          await this.controller.browseGameExecutable();
          this.refresh();
          break;
        case 'addModDir':
          await this.controller.addIncludedModDirs();
          this.refresh();
          break;
        case 'removeModDir':
          if (typeof msg.payload === 'string') {
            await this.controller.removeIncludedModDir(msg.payload);
            this.refresh();
          }
          break;
        case 'openWorld':
          await this.controller.openWorldFolder();
          break;
        case 'deleteWorld':
          await this.controller.deleteWorldFolder();
          this.refresh();
          break;
        case 'regenerateWorld':
          await this.controller.regenerateWorld();
          this.refresh();
          break;
        case 'run':
          await this.controller.runGame(false);
          this.refresh();
          break;
        case 'debug':
          await this.controller.runGame(true);
          this.refresh();
          break;
        case 'stop':
          this.controller.stopGame();
          this.refresh();
          break;
        case 'hotReload':
          this.controller.triggerHotReload();
          break;
        case 'attachDebug':
          await this.controller.attachDebugger();
          break;
      }
    });
  }

  public refresh(): void {
    if (!this.view) {
      return;
    }
    const state = this.controller.getState();
    this.view.webview.postMessage({
      type: 'state',
      payload: {
        ...state,
        isRunning: this.controller.isGameRunning(),
      },
    });
  }

  private getHtml(): string {
    return /* html */ `<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <style>
    :root {
      --gap: 10px;
    }
    * { box-sizing: border-box; }
    body {
      padding: 10px 12px 24px;
      margin: 0;
      color: var(--vscode-foreground);
      font-family: var(--vscode-font-family);
      font-size: var(--vscode-font-size);
    }
    .actions {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      margin-bottom: 12px;
    }
    .actions .full {
      grid-column: 1 / -1;
    }
    button {
      background: var(--vscode-button-background);
      color: var(--vscode-button-foreground);
      border: none;
      padding: 6px 10px;
      border-radius: 3px;
      cursor: pointer;
      font-size: 12px;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
    }
    button:hover:not(:disabled) {
      background: var(--vscode-button-hoverBackground);
    }
    button.secondary {
      background: var(--vscode-button-secondaryBackground);
      color: var(--vscode-button-secondaryForeground);
    }
    button.secondary:hover:not(:disabled) {
      background: var(--vscode-button-secondaryHoverBackground);
    }
    button.danger {
      background: var(--vscode-inputValidation-errorBackground, #5a1d1d);
      color: var(--vscode-foreground);
      border: 1px solid var(--vscode-inputValidation-errorBorder, #be1100);
    }
    button:disabled {
      opacity: 0.45;
      cursor: not-allowed;
    }
    .section {
      border-top: 1px solid var(--vscode-panel-border);
      padding-top: 10px;
      margin-top: 10px;
    }
    .section-title {
      font-weight: 600;
      font-size: 11px;
      text-transform: uppercase;
      letter-spacing: 0.4px;
      color: var(--vscode-descriptionForeground);
      margin-bottom: 8px;
    }
    .field {
      margin-bottom: 10px;
    }
    label.field-label {
      display: block;
      font-size: 12px;
      margin-bottom: 4px;
      color: var(--vscode-foreground);
    }
    .hint {
      font-size: 11px;
      color: var(--vscode-descriptionForeground);
      margin-top: 3px;
    }
    .badge {
      display: inline-block;
      font-size: 11px;
      padding: 2px 6px;
      border-radius: 3px;
      margin-top: 4px;
    }
    .badge.ok {
      background: rgba(59, 234, 98, 0.16);
      color: #4ec9b0;
    }
    .badge.warn {
      background: rgba(242, 117, 32, 0.18);
      color: #cca700;
    }
    input[type="text"], input[type="number"], select {
      width: 100%;
      background: var(--vscode-input-background);
      color: var(--vscode-input-foreground);
      border: 1px solid var(--vscode-input-border, transparent);
      padding: 5px 7px;
      border-radius: 2px;
      font-size: 12px;
      font-family: inherit;
    }
    input:focus, select:focus {
      outline: 1px solid var(--vscode-focusBorder);
    }
    .row {
      display: flex;
      gap: 6px;
      align-items: center;
    }
    .row > :first-child {
      flex: 1;
      min-width: 0;
    }
    .grid-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .checks {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 6px;
      margin-top: 4px;
    }
    .check-item {
      display: flex;
      align-items: center;
      gap: 6px;
      font-size: 12px;
      cursor: pointer;
    }
    .mod-list {
      border: 1px solid var(--vscode-input-border, var(--vscode-panel-border));
      border-radius: 2px;
      background: var(--vscode-input-background);
      min-height: 44px;
      max-height: 120px;
      overflow-y: auto;
      padding: 4px;
    }
    .mod-item {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 3px 4px;
      font-size: 11px;
      border-bottom: 1px solid var(--vscode-panel-border);
    }
    .mod-item:last-child { border-bottom: none; }
    .mod-path {
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .empty-tip {
      color: var(--vscode-descriptionForeground);
      font-size: 11px;
      text-align: center;
      padding: 10px 4px;
    }
  </style>
</head>
<body>
  <div class="actions">
    <button id="btnRun">▶ 运行游戏</button>
    <button id="btnDebug">🐞 运行并调试</button>
    <button id="btnHotReload" class="secondary">↻ 脚本热重载</button>
    <button id="btnStop" class="danger">■ 停止游戏</button>
    <button id="btnAttach" class="secondary full">🔗 仅附加 Python 断点调试 (127.0.0.1:5678)</button>
  </div>

  <div class="section">
    <div class="section-title">启动环境</div>

    <div class="field">
      <label class="field-label" for="gameExecutablePath">启动程序路径 (Minecraft.Windows.exe)</label>
      <div class="row">
        <input id="gameExecutablePath" type="text" list="exeHistory" placeholder="请选择网易开发者游戏启动器路径" />
        <button id="btnBrowseExe" class="secondary">浏览</button>
      </div>
      <datalist id="exeHistory"></datalist>
      <div id="debugSupportBadge"></div>
    </div>

    <div class="field">
      <label class="field-label" for="logLevel">日志等级</label>
      <select id="logLevel">
        <option value="NORMAL">默认（仅 Python 日志与引擎错误）</option>
        <option value="VERBOSE">全部（系统 + Python 全量日志）</option>
      </select>
    </div>

    <div class="field">
      <div class="row" style="margin-bottom:4px;">
        <label class="field-label" style="margin:0;">同时运行组件目录</label>
        <button id="btnAddModDir" class="secondary" style="padding:2px 8px;">+ 添加</button>
      </div>
      <div id="modList" class="mod-list"></div>
    </div>
  </div>

  <div class="section">
    <div class="section-title">世界设置</div>

    <div class="field">
      <label class="field-label" for="worldFullPath">游戏存档目录</label>
      <input id="worldFullPath" type="text" readonly />
      <div class="row" style="margin-top:6px;">
        <button id="btnOpenWorld" class="secondary">打开目录</button>
        <button id="btnDeleteWorld" class="secondary">移至回收站</button>
        <button id="btnNewWorld" class="secondary">新建存档</button>
      </div>
    </div>

    <div class="grid-2">
      <div class="field">
        <label class="field-label" for="worldSeed">世界种子</label>
        <input id="worldSeed" type="text" placeholder="默认随机种子" />
      </div>
      <div class="field">
        <label class="field-label" for="userName">用户名称</label>
        <input id="userName" type="text" placeholder="DevOps" />
      </div>
    </div>

    <div class="grid-2">
      <div class="field">
        <label class="field-label" for="gameMode">游戏模式</label>
        <select id="gameMode">
          <option value="CREATIVE">创造模式</option>
          <option value="SURVIVAL">生存模式</option>
        </select>
      </div>
      <div class="field">
        <label class="field-label" for="levelType">世界类型</label>
        <select id="levelType">
          <option value="DEFAULT">默认</option>
          <option value="FLAT">超平坦</option>
        </select>
      </div>
    </div>

    <div class="field">
      <label class="field-label">游戏规则</label>
      <div class="checks">
        <label class="check-item"><input id="enableCheats" type="checkbox" />启用作弊</label>
        <label class="check-item"><input id="keepInventory" type="checkbox" />死亡不掉落</label>
        <label class="check-item"><input id="doDaylightCycle" type="checkbox" />昼夜循环</label>
        <label class="check-item"><input id="doWeatherCycle" type="checkbox" />天气变化</label>
      </div>
    </div>
  </div>

  <script>
    const vscode = acquireVsCodeApi();
    const $ = (id) => document.getElementById(id);

    function emitUpdate(partial) {
      vscode.postMessage({ type: 'updateOptions', payload: partial });
    }

    $('btnRun').addEventListener('click', () => vscode.postMessage({ type: 'run' }));
    $('btnDebug').addEventListener('click', () => vscode.postMessage({ type: 'debug' }));
    $('btnStop').addEventListener('click', () => vscode.postMessage({ type: 'stop' }));
    $('btnHotReload').addEventListener('click', () => vscode.postMessage({ type: 'hotReload' }));
    $('btnAttach').addEventListener('click', () => vscode.postMessage({ type: 'attachDebug' }));
    $('btnBrowseExe').addEventListener('click', () => vscode.postMessage({ type: 'browseExe' }));
    $('btnAddModDir').addEventListener('click', () => vscode.postMessage({ type: 'addModDir' }));
    $('btnOpenWorld').addEventListener('click', () => vscode.postMessage({ type: 'openWorld' }));
    $('btnDeleteWorld').addEventListener('click', () => vscode.postMessage({ type: 'deleteWorld' }));
    $('btnNewWorld').addEventListener('click', () => vscode.postMessage({ type: 'regenerateWorld' }));

    $('gameExecutablePath').addEventListener('change', (e) => emitUpdate({ gameExecutablePath: e.target.value }));
    $('logLevel').addEventListener('change', (e) => emitUpdate({ logLevel: e.target.value }));
    $('worldSeed').addEventListener('change', (e) => emitUpdate({ worldSeed: e.target.value }));
    $('userName').addEventListener('change', (e) => emitUpdate({ userName: e.target.value }));
    $('gameMode').addEventListener('change', (e) => emitUpdate({ gameMode: e.target.value }));
    $('levelType').addEventListener('change', (e) => emitUpdate({ levelType: e.target.value }));

    $('enableCheats').addEventListener('change', (e) => emitUpdate({ enableCheats: e.target.checked }));
    $('keepInventory').addEventListener('change', (e) => emitUpdate({ keepInventory: e.target.checked }));
    $('doDaylightCycle').addEventListener('change', (e) => emitUpdate({ doDaylightCycle: e.target.checked }));
    $('doWeatherCycle').addEventListener('change', (e) => emitUpdate({ doWeatherCycle: e.target.checked }));

    window.addEventListener('message', (event) => {
      const msg = event.data;
      if (msg.type !== 'state') return;
      const s = msg.payload;

      $('gameExecutablePath').value = s.gameExecutablePath || '';
      $('logLevel').value = s.logLevel || 'NORMAL';
      $('worldFullPath').value = s.worldFullPath || '(未检测到网易世界目录)';
      $('worldSeed').value = s.worldSeed || '';
      $('userName').value = s.userName || 'DevOps';
      $('gameMode').value = s.gameMode || 'CREATIVE';
      $('levelType').value = s.levelType || 'DEFAULT';

      $('enableCheats').checked = !!s.enableCheats;
      $('keepInventory').checked = !!s.keepInventory;
      $('doDaylightCycle').checked = !!s.doDaylightCycle;
      $('doWeatherCycle').checked = !!s.doWeatherCycle;

      $('btnStop').disabled = !s.isRunning;
      $('btnHotReload').disabled = !s.isRunning;
      $('btnOpenWorld').disabled = !s.worldExists;
      $('btnDeleteWorld').disabled = !s.worldExists;

      // Detected executables datalist
      const dl = $('exeHistory');
      dl.innerHTML = '';
      (s.detectedExecutables || []).forEach((exe) => {
        const opt = document.createElement('option');
        opt.value = exe;
        dl.appendChild(opt);
      });

      // Breakpoint debug badge
      const badgeEl = $('debugSupportBadge');
      if (!s.gameExecutablePath) {
        badgeEl.innerHTML = '<span class="hint">将自动扫描各盘符下的 MCStudioDownload 目录</span>';
      } else if (s.supportsBreakpointDebug) {
        badgeEl.innerHTML = '<span class="badge ok">✓ 支持 DAP 断点调试 (127.0.0.1:' + (s.debugPort || 5678) + ')</span>';
      } else {
        badgeEl.innerHTML = '<span class="badge warn">⚠ 启动器版本低于 3.7.0.222545，不支持断点调试</span>';
      }

      // Included mod dirs
      const listEl = $('modList');
      listEl.innerHTML = '';
      if (!s.includedModDirs || s.includedModDirs.length === 0) {
        listEl.innerHTML = '<div class="empty-tip">点击右上角“+ 添加”附加其他组件目录</div>';
      } else {
        s.includedModDirs.forEach((dir) => {
          const item = document.createElement('div');
          item.className = 'mod-item';
          const span = document.createElement('span');
          span.className = 'mod-path';
          span.title = dir;
          span.textContent = dir;
          const btn = document.createElement('button');
          btn.className = 'secondary';
          btn.style.padding = '1px 6px';
          btn.textContent = '×';
          btn.onclick = () => vscode.postMessage({ type: 'removeModDir', payload: dir });
          item.appendChild(span);
          item.appendChild(btn);
          listEl.appendChild(item);
        });
      }
    });

    vscode.postMessage({ type: 'ready' });
  </script>
</body>
</html>`;
  }
}

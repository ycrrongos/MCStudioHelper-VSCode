import * as cp from 'child_process';
import * as net from 'net';
import * as vscode from 'vscode';
import { LOG_LEVEL_LABEL, MCRunOptions } from '../options/types';
import { LaunchPlan } from '../run/configRunTask';
import { ANSI, filterAndColorizeLine, formatSystemHeader } from './logFilter';

export class MCProcessTerminal implements vscode.Pseudoterminal {
  private readonly writeEmitter = new vscode.EventEmitter<string>();
  private readonly closeEmitter = new vscode.EventEmitter<number | void>();

  readonly onDidWrite: vscode.Event<string> = this.writeEmitter.event;
  readonly onDidClose: vscode.Event<number | void> = this.closeEmitter.event;

  private childProcess: cp.ChildProcess | null = null;
  private stdoutBuffer = '';
  private stderrBuffer = '';
  private ipcServer: net.Server | null = null;
  private ipcClients = new Set<net.Socket>();
  private disposed = false;

  constructor(
    private readonly launchPlan: LaunchPlan,
    private readonly options: MCRunOptions,
    private readonly onExitCallback?: () => void
  ) {}

  /**
   * Bind an ephemeral local TCP port for MCDK IPCSystem.py hot-reload communication.
   */
  public startIpcServer(): Promise<number> {
    return new Promise((resolve) => {
      const server = net.createServer((socket) => {
        this.ipcClients.add(socket);
        socket.on('close', () => this.ipcClients.delete(socket));
        socket.on('error', () => this.ipcClients.delete(socket));
      });

      server.on('error', () => resolve(0));
      server.listen(0, '127.0.0.1', () => {
        this.ipcServer = server;
        const addr = server.address();
        if (addr && typeof addr === 'object') {
          resolve(addr.port);
        } else {
          resolve(0);
        }
      });
    });
  }

  /**
   * Send TypeID=1 packet ([2B BE TypeID][4B BE Length=0]) to trigger AUTO_RELOAD in-game.
   */
  public triggerHotReload(): boolean {
    if (this.ipcClients.size === 0) {
      return false;
    }
    const packet = Buffer.alloc(6);
    packet.writeUInt16BE(1, 0); // TypeID 1 = AUTO_RELOAD
    packet.writeUInt32BE(0, 2); // DataLength = 0

    let sent = false;
    for (const client of this.ipcClients) {
      if (!client.destroyed) {
        client.write(packet);
        sent = true;
      }
    }
    if (sent) {
      this.writeSystemLine('已通过 IPC 发送脚本热重载指令');
    }
    return sent;
  }

  public isRunning(): boolean {
    return this.childProcess !== null && this.childProcess.exitCode === null && !this.childProcess.killed;
  }

  public open(): void {
    this.printStartupBanner();
    this.spawnGameProcess();
  }

  public close(): void {
    this.stop();
  }

  public handleInput(data: string): void {
    // Ctrl+C stops the running game process
    if (data === '\u0003') {
      this.writeSystemLine('收到中断信号，正在停止游戏进程...');
      this.stop();
    }
  }

  public stop(): void {
    if (this.childProcess && this.childProcess.exitCode === null) {
      try {
        if (process.platform === 'win32' && this.childProcess.pid) {
          cp.spawn('taskkill', ['/pid', String(this.childProcess.pid), '/f', '/t'], {
            windowsHide: true,
          });
        } else {
          this.childProcess.kill();
        }
      } catch {
        // Ignore kill errors
      }
    }
    this.cleanupIpc();
  }

  private printStartupBanner(): void {
    this.writeSystemLine('开始运行游戏');
    this.writeSystemLine(`日志记录模式：${LOG_LEVEL_LABEL[this.options.logLevel]}`);
    this.writeSystemLine(`启动器路径：${this.launchPlan.exePath}`);
    this.writeSystemLine(`世界存档路径：${this.launchPlan.worldFolderPath}`);

    const includedText =
      this.options.includedModDirs.length === 0
        ? '无'
        : this.options.includedModDirs.join(', ');
    this.writeSystemLine(`包含组件目录：${includedText}`);

    if (!this.launchPlan.supportsBreakpointDebug) {
      this.writeLine(
        `${formatSystemHeader()}${ANSI.YELLOW}启动器版本过低，无法使用断点调试功能（需要 3.7.0.222545 及以上版本）${ANSI.RESET}`
      );
    } else {
      this.writeSystemLine(
        `已成功在 127.0.0.1:${this.launchPlan.debugPort} 开启 DAP 调试服务`
      );
    }
  }

  private spawnGameProcess(): void {
    try {
      const child = cp.spawn(this.launchPlan.exePath, this.launchPlan.args, {
        env: {
          ...process.env,
          ...this.launchPlan.env,
        },
        windowsHide: false,
      });

      this.childProcess = child;

      child.stdout?.on('data', (chunk: Buffer) => {
        this.processChunk(chunk.toString('utf8'), false);
      });

      child.stderr?.on('data', (chunk: Buffer) => {
        this.processChunk(chunk.toString('utf8'), true);
      });

      child.on('error', (err) => {
        this.writeLine(`${ANSI.BOLD}${ANSI.RED}启动游戏进程失败：${err.message}${ANSI.RESET}`);
        this.cleanupIpc();
        this.onExitCallback?.();
      });

      child.on('close', (code) => {
        this.flushRemainingBuffers();
        this.cleanupIpc();
        this.writeLine(
          `${ANSI.BOLD}${ANSI.RED}游戏进程已退出，退出代码：${code ?? -1}${ANSI.RESET}`
        );
        this.childProcess = null;
        this.onExitCallback?.();
      });
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      this.writeLine(`${ANSI.BOLD}${ANSI.RED}无法启动进程：${message}${ANSI.RESET}`);
      this.cleanupIpc();
      this.onExitCallback?.();
    }
  }

  private processChunk(text: string, isStderr: boolean): void {
    if (isStderr) {
      this.stderrBuffer += text;
      const lines = this.stderrBuffer.split(/\r?\n/);
      this.stderrBuffer = lines.pop() ?? '';
      for (const line of lines) {
        this.emitFilteredLine(line);
      }
    } else {
      this.stdoutBuffer += text;
      const lines = this.stdoutBuffer.split(/\r?\n/);
      this.stdoutBuffer = lines.pop() ?? '';
      for (const line of lines) {
        this.emitFilteredLine(line);
      }
    }
  }

  private flushRemainingBuffers(): void {
    if (this.stdoutBuffer.trim()) {
      this.emitFilteredLine(this.stdoutBuffer);
    }
    if (this.stderrBuffer.trim()) {
      this.emitFilteredLine(this.stderrBuffer);
    }
    this.stdoutBuffer = '';
    this.stderrBuffer = '';
  }

  private emitFilteredLine(line: string): void {
    const formatted = filterAndColorizeLine(line, this.options.logLevel);
    if (formatted) {
      this.writeLine(formatted);
    }
  }

  private writeSystemLine(msg: string): void {
    this.writeLine(`${formatSystemHeader()}${msg}${ANSI.RESET}`);
  }

  private writeLine(text: string): void {
    if (!this.disposed) {
      this.writeEmitter.fire(`${text}\r\n`);
    }
  }

  private cleanupIpc(): void {
    for (const sock of this.ipcClients) {
      try {
        sock.destroy();
      } catch {
        // Ignore
      }
    }
    this.ipcClients.clear();
    if (this.ipcServer) {
      try {
        this.ipcServer.close();
      } catch {
        // Ignore
      }
      this.ipcServer = null;
    }
  }
}

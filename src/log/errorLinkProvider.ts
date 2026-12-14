import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';

const PYTHON_ERROR_REGEX = /File "([a-zA-Z0-9_.]+)", line (\d+)/g;
const JSON_ERROR_REGEX = /\s([A-Za-z0-9_\-./\\]+\.json)(?::\*?)?(?:\s*Line\s+(\d+),\s*Column\s+(\d+))?/g;

interface MCErrorTerminalLink extends vscode.TerminalLink {
  relativePath: string;
  line: number;
  column: number;
}

/**
 * Provides clickable hyperlinks in the VS Code terminal for:
 * 1. NetEase Python tracebacks: File "pkg.mod.file", line 123
 * 2. Bedrock Engine JSON errors: [ERROR][Engine] ... path/to/file.json Line 10, Column 5
 */
export class MCErrorLinkProvider implements vscode.TerminalLinkProvider<MCErrorTerminalLink> {
  provideTerminalLinks(
    context: vscode.TerminalLinkContext
  ): vscode.ProviderResult<MCErrorTerminalLink[]> {
    const links: MCErrorTerminalLink[] = [];
    const line = context.line;

    // 1. Python traceback links
    PYTHON_ERROR_REGEX.lastIndex = 0;
    let pyMatch: RegExpExecArray | null;
    while ((pyMatch = PYTHON_ERROR_REGEX.exec(line)) !== null) {
      const modulePath = pyMatch[1];
      const lineNumber = parseInt(pyMatch[2], 10);
      if (!modulePath || Number.isNaN(lineNumber)) {
        continue;
      }
      const relativePath = `${modulePath.replace(/\./g, '/')}.py`;
      links.push({
        startIndex: pyMatch.index,
        length: pyMatch[0].length,
        tooltip: `打开 ${relativePath}:${lineNumber}`,
        relativePath,
        line: Math.max(1, lineNumber),
        column: 1,
      });
    }

    // 2. Engine JSON error links
    if (line.includes('[ERROR][Engine]')) {
      JSON_ERROR_REGEX.lastIndex = 0;
      let jsonMatch: RegExpExecArray | null;
      while ((jsonMatch = JSON_ERROR_REGEX.exec(line)) !== null) {
        const rawFile = jsonMatch[1];
        if (!rawFile) {
          continue;
        }
        const lineNumber = jsonMatch[2] ? parseInt(jsonMatch[2], 10) : 1;
        const colNumber = jsonMatch[3] ? parseInt(jsonMatch[3], 10) : 1;
        links.push({
          startIndex: jsonMatch.index + 1, // Skip leading whitespace
          length: jsonMatch[0].length - 1,
          tooltip: `打开 ${rawFile}:${lineNumber}`,
          relativePath: rawFile.replace(/\\/g, '/'),
          line: Math.max(1, lineNumber),
          column: Math.max(1, colNumber),
        });
      }
    }

    return links;
  }

  async handleTerminalLink(link: MCErrorTerminalLink): Promise<void> {
    const uri = await this.resolveFile(link.relativePath);
    if (!uri) {
      vscode.window.showWarningMessage(`未在工作区中找到文件：${link.relativePath}`);
      return;
    }

    const doc = await vscode.workspace.openTextDocument(uri);
    const editor = await vscode.window.showTextDocument(doc, { preview: false });
    const pos = new vscode.Position(
      Math.max(0, link.line - 1),
      Math.max(0, link.column - 1)
    );
    editor.selection = new vscode.Selection(pos, pos);
    editor.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
  }

  private async resolveFile(relativePath: string): Promise<vscode.Uri | null> {
    const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
    const fileName = path.posix.basename(normalized);

    // Search workspace files by basename, then prefer exact suffix match
    const candidates = await vscode.workspace.findFiles(
      `**/${fileName}`,
      '**/{node_modules,.git,__pycache__}/**',
      50
    );

    if (candidates.length > 0) {
      const exact = candidates.find((u) =>
        u.fsPath.replace(/\\/g, '/').toLowerCase().endsWith(normalized.toLowerCase())
      );
      return exact ?? candidates[0];
    }

    // Fallback: search configured includedModDirs
    const extraDirs = vscode.workspace
      .getConfiguration('mcstudioHelper')
      .get<string[]>('includedModDirs', []);

    for (const dir of extraDirs) {
      const direct = path.join(dir, normalized);
      if (fs.existsSync(direct) && fs.statSync(direct).isFile()) {
        return vscode.Uri.file(direct);
      }
    }

    return null;
  }
}

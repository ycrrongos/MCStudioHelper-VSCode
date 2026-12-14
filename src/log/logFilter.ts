import { LogLevel } from '../options/types';

export const ANSI = {
  RESET: '\u001B[0m',
  RED: '\u001B[31m',
  GREEN: '\u001B[32m',
  YELLOW: '\u001B[33m',
  DARK_GRAY: '\u001B[90m',
  GRAY: '\u001B[37m',
  CYAN: '\u001B[36m',
  BOLD: '\u001B[1m',
};

const SYS_LOG_REGEX =
  /^\[(\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}:\d{2}:\d{3})\s(VERBOSE|INFO|WARN|ERROR)\s(\S+)\s(\d+)\s(\d+)\]\s(.*)$/;

const GAME_LOG_REGEX =
  /^\[Python\]\s\[(\d{4}-\d{2}-\d{2}\s\d{2}:\d{2}:\d{2},\d{3})\]\s(.*)$/;

const BRACKET_REGEX = /\[(.*?)\]/g;

const PYTHON_HEADER = '[Python]';

export function getColoredLog(text: string): string {
  if (text.includes('ERROR')) {
    return ANSI.RED;
  }
  if (text.includes('WARN')) {
    return ANSI.YELLOW;
  }
  if (text.includes('SUC')) {
    return ANSI.GREEN;
  }
  if (text.includes('INFO')) {
    return ANSI.GRAY;
  }
  if (text.includes('VERBOSE')) {
    return ANSI.DARK_GRAY;
  }
  return ANSI.RESET;
}

export function formatSystemHeader(): string {
  const now = new Date();
  const pad = (n: number, len = 2) => String(n).padStart(len, '0');
  const timeStr = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(
    now.getHours()
  )}:${pad(now.getMinutes())}:${pad(now.getSeconds())},${pad(now.getMilliseconds(), 3)}`;
  return `${ANSI.BOLD}${ANSI.CYAN}[${timeStr}] [INFO] [System] `;
}

export function filterAndColorizeLine(rawLine: string, logLevel: LogLevel): string | null {
  const trimmed = rawLine.trim();
  if (!trimmed) {
    return null;
  }
  if (logLevel === 'VERBOSE') {
    return handleVerboseLog(trimmed);
  }
  return handleNormalLog(trimmed);
}

function handleNormalLog(lineInput: string): string | null {
  let line = lineInput;

  // [ERROR][Engine] often appears before [Python] prefix is attached
  if (lineInput.includes('[ERROR][Engine]') && !lineInput.startsWith(PYTHON_HEADER)) {
    line = `${PYTHON_HEADER} ${lineInput}`;
  }

  const match = GAME_LOG_REGEX.exec(line);
  if (!match) {
    if (line.startsWith(PYTHON_HEADER)) {
      const trimLine = line.slice(PYTHON_HEADER.length).trim();
      const color = getColoredLog(trimLine);
      return `${color}${trimLine}${ANSI.RESET}`;
    }
    return null;
  }

  const rest = match[2];
  const tokens: string[] = [];
  BRACKET_REGEX.lastIndex = 0;
  let tokenMatch: RegExpExecArray | null;
  while ((tokenMatch = BRACKET_REGEX.exec(rest)) !== null) {
    tokens.push(tokenMatch[1]);
  }

  const level = tokens[0] ?? '';
  const moduleName = tokens[1] ?? '';

  // Filter out noisy Engine INFO logs
  if (moduleName === 'Engine' && level === 'INFO') {
    return null;
  }

  const message = rest.replace(/\[.*?\]/g, '').trim();
  if (message === 'get_cls' || message === 'get_cls success!!!') {
    return null;
  }

  let color = getColoredLog(level);
  if (moduleName === 'Developer' && level === 'INFO') {
    color = ANSI.DARK_GRAY;
  }

  const trimLine = line.slice(PYTHON_HEADER.length).trim();
  return `${color}${trimLine}${ANSI.RESET}`;
}

function handleVerboseLog(line: string): string {
  const sysMatch = SYS_LOG_REGEX.exec(line);
  if (sysMatch) {
    const level = sysMatch[2];
    const color = getColoredLog(level);
    return `${color}${line}${ANSI.RESET}`;
  }

  const gameMatch = GAME_LOG_REGEX.exec(line);
  if (gameMatch) {
    const rest = gameMatch[2];
    const tokens: string[] = [];
    BRACKET_REGEX.lastIndex = 0;
    let tokenMatch: RegExpExecArray | null;
    while ((tokenMatch = BRACKET_REGEX.exec(rest)) !== null) {
      tokens.push(tokenMatch[1]);
    }
    const level = tokens[0] ?? '';
    const color = getColoredLog(level);
    return `${color}${line}${ANSI.RESET}`;
  }

  let color = getColoredLog(line);
  if (line.startsWith('NO LOG FILE!')) {
    color = ANSI.DARK_GRAY;
  }
  return `${color}${line}${ANSI.RESET}`;
}

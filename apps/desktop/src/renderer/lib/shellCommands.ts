import { createContext, useContext } from 'react';

/** Writes a command into the terminal of the task on screen. Null where there is no terminal. */
const TerminalInsertContext = createContext<((command: string) => void) | null>(null);
export const TerminalInsertProvider = TerminalInsertContext.Provider;
export const useTerminalInsert = () => useContext(TerminalInsertContext);

const POSIX_RE = /^(bash|sh|zsh|shell|console|terminal)$/;
const POWERSHELL_RE = /^(powershell|ps1|pwsh)$/;

export function isShellLanguage(language: string): boolean {
  const name = language.toLowerCase();
  return POSIX_RE.test(name) || POWERSHELL_RE.test(name);
}

const PROMPT_RE = /^\s*(?:\$|PS [^>\n]*>)\s+/;
/** Commands that only make sense together with the lines around them. */
const SCRIPT_RE = /<<|@['"]\s*$|[{(|]\s*$|^\s*(?:if|for|foreach|while|until|case|function|do|done|then|fi|esac|else|elif|[{})])(?=\W|$)/;

/** Cuts at `mark` where it is not inside quotes. Null when a quote stays open. */
function splitOutsideQuotes(line: string, mark: string): string[] | null {
  const parts: string[] = [];
  let quote = '';
  let start = 0;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i]!;
    if (quote) {
      if (char === quote) quote = '';
    } else if (char === '"' || char === "'") {
      quote = char;
    } else if (line.startsWith(mark, i)) {
      parts.push(line.slice(start, i).trim());
      start = i + mark.length;
      i = start - 1;
    }
  }
  if (quote) return null;
  return [...parts, line.slice(start).trim()];
}

/**
 * The commands in a code block, each on one line. Empty when the block is a script or holds
 * characters that a terminal could take for a key press, such as Enter.
 */
export function readCommands(language: string, code: string, isWindows: boolean): string[] {
  const name = language.toLowerCase();
  const isPowerShell = POWERSHELL_RE.test(name);
  if (!isPowerShell && !POSIX_RE.test(name)) return [];
  if (isPowerShell && !isWindows) return [];
  if (/[\p{Cc}\p{Cf}]/u.test(code.replace(/[\n\t]/g, ''))) return [];

  let lines = code
    .replace(isPowerShell ? /\s`\n\s*/g : /\s*\\\n\s*/g, ' ')
    .replaceAll('\t', ' ')
    .split('\n');
  // With prompts, the lines without one are output.
  if (lines.some((line) => PROMPT_RE.test(line))) {
    lines = lines.filter((line) => PROMPT_RE.test(line)).map((line) => line.replace(PROMPT_RE, ''));
  }
  lines = lines.map((line) => line.trim()).filter((line) => line && !line.startsWith('#'));

  const commands: string[] = [];
  for (const line of lines) {
    const steps = splitOutsideQuotes(line, '&&');
    if (!steps || steps.some((step) => !step) || SCRIPT_RE.test(line)) return [];
    // The PowerShell that comes with Windows does not know `&&`.
    commands.push(
      isWindows ? steps.reduceRight((rest, step) => `${step}; if ($?) { ${rest} }`) : line,
    );
  }
  return commands;
}

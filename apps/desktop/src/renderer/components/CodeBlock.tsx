import React, { useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, SquareTerminal } from 'lucide-react';
import { anchorRect } from '../lib/anchorRect';
import { copyToClipboard } from '../lib/client';
import { highlightCodeLine, isKnownLanguage } from '../lib/highlight';
import { readCommands, useTerminalInsert } from '../lib/shellCommands';
import { useFlash } from '../lib/useFlash';
import { ContextMenu } from './ContextMenu';

/** Longer blocks show their start until the user asks for the rest. */
const MAX_OPEN_LINES = 30;
const FOLDED_LINES = 18;

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, flash] = useFlash();
  return (
    <button
      type="button"
      onClick={() => void copyToClipboard(text).then((ok) => ok && flash())}
      className="kumpanya-press inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] hover:bg-[var(--bg-hover)]"
      style={{ color: copied ? 'var(--status-verified)' : 'var(--text-secondary)' }}
    >
      {copied ? <Check size={12} strokeWidth={1.75} /> : <Copy size={12} strokeWidth={1.5} />}
      <span>{copied ? 'Copied' : label}</span>
    </button>
  );
}

/** Writes a command into the terminal. The user presses Enter. With several, the user picks one. */
function TerminalButton({ language, code }: { language: string; code: string }) {
  const insert = useTerminalInsert();
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  if (!insert) return null;
  const commands = readCommands(language, code, window.kumpanyaHost?.platform === 'win32');
  if (commands.length === 0) return null;
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        title="Write it into the terminal, without running it"
        aria-haspopup={commands.length > 1 ? 'menu' : undefined}
        onClick={() => {
          if (commands.length === 1) return insert(commands[0]!);
          const rect = anchorRect(buttonRef.current!);
          setMenu({ x: rect.left, y: rect.bottom + 6 });
        }}
        className="kumpanya-press inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] hover:bg-[var(--bg-hover)]"
        style={{ color: 'var(--text-secondary)' }}
      >
        <SquareTerminal size={12.5} strokeWidth={1.5} />
        <span>Terminal</span>
      </button>
      {menu && (
        <ContextMenu
          {...menu}
          onClose={() => setMenu(null)}
          items={commands.map((command, i) => ({
            id: String(i),
            label: command,
            onSelect: () => insert(command),
          }))}
        />
      )}
    </>
  );
}

function DiffLine({ line }: { line: string }) {
  const isAdded = line.startsWith('+');
  const isRemoved = line.startsWith('-');
  return (
    <span
      className="-mx-3.5 block px-3.5"
      style={{
        backgroundColor: isAdded ? 'var(--ga)' : isRemoved ? 'var(--ra)' : undefined,
        color: isAdded ? 'var(--gr)' : isRemoved ? 'var(--rd)' : line.startsWith('@@') ? 'var(--mu)' : undefined,
      }}
    >
      {line || ' '}
    </span>
  );
}

export function CodeText({ language, code }: { language: string; code: string }) {
  const name = language.toLowerCase();
  if (name === 'diff' || name === 'patch') {
    return code.split('\n').map((line, i) => <DiffLine key={i} line={line} />);
  }
  if (!isKnownLanguage(name)) return code;
  return code.split('\n').map((line, i) => (
    <React.Fragment key={i}>
      {i > 0 && '\n'}
      {line && highlightCodeLine(line, name)}
    </React.Fragment>
  ));
}

export function CodeBlock({
  language,
  code,
  actions,
  folds = false,
}: {
  language: string;
  code: string;
  /** More buttons next to Copy. */
  actions?: React.ReactNode;
  /** Shortens a long block. */
  folds?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const lines = folds ? code.split('\n') : [];
  const isLong = lines.length > MAX_OPEN_LINES;
  const shown = isLong && !open ? lines.slice(0, FOLDED_LINES).join('\n') : code;
  return (
    <div
      className="my-3 overflow-hidden rounded-[8px] border"
      style={{ backgroundColor: 'var(--bg-surface)', borderColor: 'var(--border)' }}
    >
      <div
        className="flex h-8 items-center gap-1 border-b pr-1.5 pl-3 text-[12px]"
        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
      >
        <span className="no-ligatures min-w-0 flex-1 truncate font-mono">{language || 'text'}</span>
        {actions}
        <TerminalButton language={language} code={code} />
        <CopyButton text={code} />
      </div>
      <pre className="no-ligatures overflow-x-auto px-3.5 py-3 font-mono text-[12.5px] leading-[1.55]">
        <code className="block w-max min-w-full">
          <CodeText language={language} code={shown} />
        </code>
      </pre>
      {isLong && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="flex h-8 w-full items-center gap-1.5 border-t px-3 text-[12.5px] transition-colors hover:bg-[var(--bg-hover)]"
          style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-secondary)' }}
        >
          {open ? <ChevronUp size={13} strokeWidth={1.7} /> : <ChevronDown size={13} strokeWidth={1.7} />}
          <span>{open ? 'Show less' : `Show all ${lines.length} lines`}</span>
        </button>
      )}
    </div>
  );
}

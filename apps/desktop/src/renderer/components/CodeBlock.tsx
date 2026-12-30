import React, { useMemo, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronUp, Copy, SquareTerminal } from 'lucide-react';
import { anchorRect } from '../lib/anchorRect';
import { copyToClipboard } from '../lib/client';
import { highlightCodeLine, isKnownLanguage } from '../lib/highlight';
import { readDiff, type DiffRow } from '../lib/diffText';
import { isShellLanguage, readCommands, useTerminalInsert } from '../lib/shellCommands';
import { useFlash } from '../lib/useFlash';
import { IconButton } from './Button';
import { ContextMenu } from './ContextMenu';
import { FileIcon } from './FileIcon';

/** Longer blocks show their start until the user asks for the rest. */
const MAX_OPEN_LINES = 30;
const FOLDED_LINES = 18;

export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, flash] = useFlash();
  return (
    <IconButton
      size="sm"
      title={copied ? 'Copied' : label}
      aria-label={copied ? 'Copied' : label}
      onClick={() => void copyToClipboard(text).then((ok) => ok && flash())}
    >
      {copied ? (
        <Check size={13} strokeWidth={2} style={{ color: 'var(--gr)' }} />
      ) : (
        <Copy size={13} strokeWidth={1.6} />
      )}
    </IconButton>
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
      <IconButton
        ref={buttonRef}
        size="sm"
        title="Write it into the terminal, without running it"
        aria-label="Write it into the terminal"
        aria-haspopup={commands.length > 1 ? 'menu' : undefined}
        onClick={() => {
          if (commands.length === 1) return insert(commands[0]!);
          const rect = anchorRect(buttonRef.current!);
          setMenu({ x: rect.left, y: rect.bottom + 6 });
        }}
      >
        <SquareTerminal size={14} strokeWidth={1.6} />
      </IconButton>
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

const ROW_COLORS: Partial<Record<DiffRow['kind'], string>> = {
  added: 'color-mix(in srgb, var(--gr), transparent 86%)',
  removed: 'color-mix(in srgb, var(--rd), transparent 88%)',
};

function DiffRows({ rows }: { rows: readonly DiffRow[] }) {
  const hasNumbers = rows.some((row) => row.number);
  return rows.map((row, i) =>
    row.kind === 'gap' ? (
      <span key={i} aria-hidden="true" className="block h-2.5" />
    ) : (
      <span key={i} className="-mx-3.5 block px-3.5" style={{ backgroundColor: ROW_COLORS[row.kind] }}>
        {hasNumbers && (
          <span className="inline-block w-[34px] select-none" style={{ color: 'var(--fa)' }}>
            {row.number}
          </span>
        )}
        <span className="inline-block w-[18px]">
          {row.kind === 'added' ? '+' : row.kind === 'removed' ? '-' : ' '}
        </span>
        {row.text}
      </span>
    ),
  );
}

function CodeText({ language, code }: { language: string; code: string }) {
  const name = language.toLowerCase();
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
  const diff = useMemo(() => (/^(diff|patch)$/i.test(language) ? readDiff(code) : null), [language, code]);
  const lines = diff ? diff.rows : code.split('\n');
  const isLong = folds && lines.length > MAX_OPEN_LINES;
  const end = isLong && !open ? FOLDED_LINES : lines.length;
  const buttons = (
    <>
      {actions}
      <TerminalButton language={language} code={code} />
      <CopyButton text={code} />
    </>
  );

  if (!actions && isShellLanguage(language) && lines.length === 1 && code.trim()) {
    return (
      <div className="kumpanya-code no-ligatures my-2.5 flex min-h-[38px] items-center pr-1.5 pl-3.5 font-mono text-[12.5px]">
        {!/^\s*(\$|PS .*>)\s/.test(code) && (
          <span aria-hidden="true" className="mr-2.5 select-none" style={{ color: 'var(--fa)' }}>
            $
          </span>
        )}
        <code className="min-w-0 flex-1 overflow-x-auto py-2 whitespace-pre">
          <CodeText language={language} code={code} />
        </code>
        <span className="ml-2 flex shrink-0 items-center gap-0.5">{buttons}</span>
      </div>
    );
  }
  return (
    <div className="kumpanya-code my-3.5">
      <div
        className="kumpanya-code-head flex h-[34px] items-center gap-0.5 pr-1.5 pl-3.5 text-[12px]"
        style={{ color: 'var(--mu)' }}
      >
        <span className="no-ligatures flex min-w-0 flex-1 items-center gap-1.5 font-mono">
          {diff?.file && <FileIcon path={diff.file} size={13} />}
          <span className="truncate">{diff?.file ?? (language || 'text')}</span>
          {diff && (
            <span className="ml-1 shrink-0 font-semibold">
              <span style={{ color: 'var(--gr)' }}>+{diff.added}</span>{' '}
              <span style={{ color: 'var(--rd)' }}>-{diff.removed}</span>
            </span>
          )}
        </span>
        {buttons}
      </div>
      <pre className="no-ligatures overflow-x-auto px-3.5 py-2.5 font-mono text-[12.5px] leading-[1.6]">
        <code className="block w-max min-w-full">
          {diff ? (
            <DiffRows rows={diff.rows.slice(0, end)} />
          ) : (
            <CodeText language={language} code={end < lines.length ? (lines as string[]).slice(0, end).join('\n') : code} />
          )}
        </code>
      </pre>
      {isLong && (
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className="kumpanya-code-head flex h-[32px] w-full items-center gap-1.5 px-3.5 text-[12.5px] transition-colors hover:text-[var(--ink)]"
          style={{ color: 'var(--mu)' }}
        >
          {open ? <ChevronUp size={13} strokeWidth={1.7} /> : <ChevronDown size={13} strokeWidth={1.7} />}
          <span>{open ? 'Show less' : `Show all ${lines.length} lines`}</span>
        </button>
      )}
    </div>
  );
}

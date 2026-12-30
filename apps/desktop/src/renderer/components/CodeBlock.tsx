import React from 'react';
import { Check, Copy } from 'lucide-react';
import { copyToClipboard } from '../lib/client';
import { highlightCodeLine, isKnownLanguage } from '../lib/highlight';
import { useFlash } from '../lib/useFlash';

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
}: {
  language: string;
  code: string;
  /** More buttons next to Copy. */
  actions?: React.ReactNode;
}) {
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
        <CopyButton text={code} />
      </div>
      <pre className="no-ligatures overflow-x-auto px-3.5 py-3 font-mono text-[12.5px] leading-[1.55]">
        <code className="block w-max min-w-full">
          <CodeText language={language} code={code} />
        </code>
      </pre>
    </div>
  );
}

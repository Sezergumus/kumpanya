import React, { useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { copyToClipboard } from './client';
import { FileLink, linkFiles, useFileLinks, type FileLinks } from './fileLinks';

function CodeBlock({ language, code }: { language: string; code: string }) {
  const [copied, setCopied] = useState(false);

  const handleCopy = async () => {
    const ok = await copyToClipboard(code);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    }
  };

  return (
    <div
      className="my-3 overflow-hidden rounded-[8px] border"
      style={{
        backgroundColor: 'var(--bg-surface)',
        borderColor: 'var(--border)',
      }}
    >
      <div
        className="flex h-8 items-center justify-between border-b px-3 text-[12px]"
        style={{
          borderColor: 'var(--border-subtle)',
          color: 'var(--text-muted)',
        }}
      >
        <span className="font-mono no-ligatures">{language || 'text'}</span>
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="kumpanya-press inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[12px] hover:bg-[var(--bg-hover)]"
          style={{ color: copied ? 'var(--status-verified)' : 'var(--text-secondary)' }}
        >
          {copied ? <Check size={12} strokeWidth={1.75} /> : <Copy size={12} strokeWidth={1.5} />}
          <span>{copied ? 'Copied' : 'Copy'}</span>
        </button>
      </div>
      <pre className="no-ligatures overflow-x-auto px-3.5 py-3 text-[12.5px] leading-[1.55] font-mono">
        <code>{code}</code>
      </pre>
    </div>
  );
}

function renderText(
  text: string,
  keyPrefix: string,
  links: FileLinks | null,
  taskId: string | undefined,
): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*|\[([^\]]+)\]\(<?([^)>\n]+)>?\))/g;
  const plain = (part: string) => linkFiles(part, links, `${keyPrefix}_${idx}`, taskId);
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let idx = 0;

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(...plain(text.slice(lastIndex, match.index)));
    }
    const token = match[0];
    idx += 1;
    const isCode = token.startsWith('`') && token.endsWith('`');
    const target = isCode
      ? links?.resolve(token.slice(1, -1))
      : match[3] && !/^https?:/i.test(match[3])
        ? links?.resolve(decodePath(match[3]))
        : null;
    if (target) {
      nodes.push(
        <FileLink key={`${keyPrefix}_l_${idx}`} target={target} taskId={taskId} isName={isCode}>
          {isCode ? token.slice(1, -1) : match[2]!.replaceAll('`', '')}
        </FileLink>,
      );
    } else if (isCode) {
      nodes.push(
        <code
          key={`${keyPrefix}_c_${idx}`}
          className="no-ligatures rounded-[5px] px-[5px] py-[2px] font-mono text-[0.88em] font-medium"
          style={{ backgroundColor: 'var(--cd)', color: 'var(--cc)' }}
        >
          {token.slice(1, -1)}
        </code>
      );
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push(
        <strong key={`${keyPrefix}_b_${idx}`} className="font-semibold">
          {plain(token.slice(2, -2))}
        </strong>
      );
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push(<em key={`${keyPrefix}_i_${idx}`}>{plain(token.slice(1, -1))}</em>);
    } else if (match[2] && match[3] && !/^https?:\/\/\S+$/i.test(match[3])) {
      // Neither a web address nor a file that exists.
      nodes.push(match[2]);
    } else if (match[2] && match[3]) {
      nodes.push(
        <a
          key={`${keyPrefix}_a_${idx}`}
          href={match[3]}
          target="_blank"
          rel="noreferrer"
          className="underline decoration-[var(--border-strong)] underline-offset-2 hover:decoration-[var(--accent)]"
          style={{ color: 'var(--accent)' }}
        >
          {match[2]}
        </a>
      );
    }
    lastIndex = match.index + token.length;
  }

  if (lastIndex < text.length) {
    nodes.push(...plain(text.slice(lastIndex)));
  }
  return nodes;
}

function decodePath(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

const TABLE_RULE_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll('\\|', '|'));
}

/** `taskId` is the task the text comes from, where that is not the open one. */
export function MarkdownProse({ content, taskId }: { content: string; taskId?: string }) {
  const links = useFileLinks();
  const renderInline = (text: string, keyPrefix: string) => renderText(text, keyPrefix, links, taskId);
  const blocks: React.ReactNode[] = [];
  const lines = content.replace(/\r\n/g, '\n').split('\n');
  let i = 0;
  let blockIdx = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';

    if (line.trimStart().startsWith('```')) {
      const lang = line.trimStart().slice(3).trim();
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trimStart().startsWith('```')) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      i += 1;
      blockIdx += 1;
      blocks.push(<CodeBlock key={`cb_${blockIdx}`} language={lang} code={codeLines.join('\n')} />);
      continue;
    }

    if (!line.trim()) {
      i += 1;
      continue;
    }

    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(line);
    if (headingMatch?.[1] && headingMatch[2]) {
      const level = headingMatch[1].length;
      blockIdx += 1;
      const cls =
        level === 1
          ? 'mt-4 mb-2 text-[17px] font-semibold tracking-[-0.015em]'
          : level === 2
            ? 'mt-4 mb-1.5 text-[15px] font-semibold tracking-[-0.01em]'
            : 'mt-3 mb-1 text-[14px] font-semibold';
      blocks.push(
        <div key={`h_${blockIdx}`} className={cls} style={{ color: 'var(--text-primary)' }}>
          {renderInline(headingMatch[2], `h_${blockIdx}`)}
        </div>
      );
      i += 1;
      continue;
    }

    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) {
      blockIdx += 1;
      blocks.push(<hr key={`hr_${blockIdx}`} className="my-4 border-[var(--border)]" />);
      i += 1;
      continue;
    }

    if (line.includes('|') && TABLE_RULE_RE.test(lines[i + 1] ?? '') && (lines[i + 1] ?? '').includes('|')) {
      const head = splitRow(line);
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && (lines[i] ?? '').includes('|')) {
        rows.push(splitRow(lines[i] ?? ''));
        i += 1;
      }
      blockIdx += 1;
      const table = `t_${blockIdx}`;
      blocks.push(
        <div key={table} className="my-3 overflow-x-auto">
          <table className="border-collapse text-[13.5px] leading-[1.5]">
            <thead>
              <tr>
                {head.map((cell, c) => (
                  <th
                    key={c}
                    className="border-b py-1.5 pr-5 text-left font-semibold"
                    style={{ borderColor: 'var(--border-strong)' }}
                  >
                    {renderInline(cell, `${table}_h${c}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, r) => (
                <tr key={r}>
                  {head.map((_, c) => (
                    <td
                      key={c}
                      className="border-b py-1.5 pr-5 align-top"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      {renderInline(row[c] ?? '', `${table}_${r}_${c}`)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>,
      );
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^\s*[-*]\s+/, ''));
        i += 1;
      }
      blockIdx += 1;
      blocks.push(
        <ul key={`ul_${blockIdx}`} className="my-2 list-disc space-y-1 pl-5 text-[14px] leading-[1.6]">
          {items.map((item, idx) => (
            <li key={`li_${blockIdx}_${idx}`}>{renderInline(item, `li_${blockIdx}_${idx}`)}</li>
          ))}
        </ul>
      );
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i] ?? '')) {
        items.push((lines[i] ?? '').replace(/^\s*\d+\.\s+/, ''));
        i += 1;
      }
      blockIdx += 1;
      blocks.push(
        <ol
          key={`ol_${blockIdx}`}
          className="my-2 list-decimal space-y-1 pl-5 text-[14px] leading-[1.6]"
        >
          {items.map((item, idx) => (
            <li key={`oli_${blockIdx}_${idx}`}>{renderInline(item, `oli_${blockIdx}_${idx}`)}</li>
          ))}
        </ol>
      );
      continue;
    }

    if (line.startsWith('>')) {
      const qLines: string[] = [];
      while (i < lines.length && (lines[i] ?? '').startsWith('>')) {
        qLines.push((lines[i] ?? '').replace(/^>\s?/, ''));
        i += 1;
      }
      blockIdx += 1;
      blocks.push(
        <blockquote
          key={`bq_${blockIdx}`}
          className="my-2.5 border-l-2 pl-3.5 text-[13.5px] leading-[1.55]"
          style={{ borderColor: 'var(--border-strong)', color: 'var(--text-secondary)' }}
        >
          {renderInline(qLines.join(' '), `bq_${blockIdx}`)}
        </blockquote>
      );
      continue;
    }

    const paraLines: string[] = [line];
    i += 1;
    while (
      i < lines.length &&
      (lines[i] ?? '').trim() !== '' &&
      !(lines[i] ?? '').trimStart().startsWith('```') &&
      !/^(#{1,6})\s+/.test(lines[i] ?? '') &&
      !/^\s*[-*]\s+/.test(lines[i] ?? '') &&
      !/^\s*\d+\.\s+/.test(lines[i] ?? '') &&
      !(lines[i] ?? '').startsWith('>') &&
      !((lines[i] ?? '').includes('|') && TABLE_RULE_RE.test(lines[i + 1] ?? ''))
    ) {
      paraLines.push(lines[i] ?? '');
      i += 1;
    }
    blockIdx += 1;
    blocks.push(
      <p key={`p_${blockIdx}`} className="my-2 text-[14px] leading-[1.62] first:mt-0 last:mb-0">
        {renderInline(paraLines.join('\n'), `p_${blockIdx}`)}
      </p>
    );
  }

  return <div className="min-w-0 break-words">{blocks}</div>;
}

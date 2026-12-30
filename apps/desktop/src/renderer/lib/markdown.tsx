import React, { useEffect, useMemo, useState } from 'react';
import { Check, Info, Lightbulb, OctagonAlert, TriangleAlert, type LucideIcon } from 'lucide-react';
import { CodeBlock } from '../components/CodeBlock';
import { DataTable } from '../components/DataTable';
import { MermaidBlock } from '../components/MermaidBlock';
import { FileLink, linkFiles, useFileLinks, type FileLinks, type FileTarget } from './fileLinks';

interface Context {
  links: FileLinks | null;
  /** The task the text comes from, where that is not the open one. */
  taskId?: string;
  /** Shortens long code. */
  folds?: boolean;
}

const INLINE_RE = new RegExp(
  [
    '(?<ticks>`+)(?<code>.+?)(?<!`)\\k<ticks>(?!`)',
    '!\\[(?<alt>[^\\]]*)\\]\\(<?(?<image>[^)>\\s]+)>?(?:\\s+"[^"]*")?\\)',
    '\\[(?<label>(?:`[^`]*`|[^\\]`])+)\\]\\(<?(?<href>(?:[^()<>\\n"]|\\([^()\\n]*\\))+?)>?(?:\\s+"[^"]*")?\\)',
    '\\*\\*(?=\\S)(?<bold>.+?)(?<=\\S)\\*\\*(?!\\*)',
    '(?<!\\w)__(?=\\S)(?<bold2>[^_].*?)(?<=\\S)__(?![\\w.])',
    '(?<![\\w*])\\*(?=[^\\s*])(?<italic>[^*]+?)(?<=\\S)\\*(?![\\w*])',
    '(?<!\\w)_(?=[^\\s_])(?<italic2>[^_]+?)(?<=\\S)_(?!\\w)',
    '~~(?=\\S)(?<gone>.+?)(?<=\\S)~~',
    '(?<url>https?:\\/\\/[^\\s<>`"]+)',
    '\\\\(?<escaped>[*`~|#[\\]])',
  ].join('|'),
  'gs',
);

function renderInline(text: string, key: string, context: Context): React.ReactNode[] {
  const nodes: React.ReactNode[] = [];
  const plain = (part: string, at: number) =>
    nodes.push(...linkFiles(part, context.links, `${key}_${at}`, context.taskId));
  let end = 0;

  for (const match of text.matchAll(INLINE_RE)) {
    const at = match.index;
    const id = `${key}_${at}`;
    const g = match.groups!;
    let length = match[0].length;
    if (at > end) plain(text.slice(end, at), end);

    if (g['code'] !== undefined) {
      const code = g['code'].replace(/^ (.*[^ ].*) $/s, '$1');
      const target = context.links?.resolve(code);
      nodes.push(
        target ? (
          <FileLink key={id} target={target} taskId={context.taskId}>
            {code}
          </FileLink>
        ) : (
          <code
            key={id}
            className="no-ligatures rounded-[5px] px-[5px] py-[2px] font-mono text-[0.88em] font-medium"
            style={{ backgroundColor: 'var(--me)' }}
          >
            {code}
          </code>
        ),
      );
    } else if (g['image'] !== undefined) {
      const target = context.links?.resolve(decodePath(g['image']));
      if (target) nodes.push(<Picture key={id} target={target} alt={g['alt'] ?? ''} taskId={context.taskId} />);
      else if (isWebAddress(g['image'])) nodes.push(<WebLink key={id} href={g['image']}>{g['alt'] || g['image']}</WebLink>);
      else nodes.push(g['alt']);
    } else if (g['href'] !== undefined) {
      const target = isWebAddress(g['href']) ? null : context.links?.resolve(decodePath(g['href']));
      const label = g['label'] ?? '';
      if (target) {
        nodes.push(
          <FileLink key={id} target={target} taskId={context.taskId}>
            {label.replaceAll('`', '')}
          </FileLink>,
        );
      } else {
        const content = renderInline(label, id, { links: null });
        // Neither a web address nor a file that exists stays plain text.
        nodes.push(isWebAddress(g['href']) ? <WebLink key={id} href={g['href']}>{content}</WebLink> : content);
      }
    } else if (g['url']) {
      // The end of the sentence is not part of the address.
      let url = g['url'].replace(/[.,;:!?'*_~]+$/, '');
      if (url.endsWith(')') && !url.includes('(')) url = url.replace(/\)+$/, '');
      length = url.length;
      nodes.push(<WebLink key={id} href={url}>{url}</WebLink>);
      if (length < match[0].length) plain(match[0].slice(length), at + length);
      length = match[0].length;
    } else if (g['escaped']) {
      nodes.push(g['escaped']);
    } else {
      const bold = g['bold'] ?? g['bold2'];
      const italic = g['italic'] ?? g['italic2'];
      const content = renderInline(bold ?? italic ?? g['gone'] ?? '', id, context);
      if (bold !== undefined) nodes.push(<strong key={id} className="font-semibold">{content}</strong>);
      else if (italic !== undefined) nodes.push(<em key={id}>{content}</em>);
      else nodes.push(<del key={id}>{content}</del>);
    }
    end = at + length;
  }
  if (end < text.length) plain(text.slice(end), end);
  return nodes;
}

const isWebAddress = (href: string) => /^https?:\/\/\S+$/i.test(href);

function WebLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="break-words underline decoration-[var(--fa)] underline-offset-[3px] transition-colors hover:text-[var(--ac-fg)] hover:decoration-current"
    >
      {children}
    </a>
  );
}

/** A picture from the folder of the task. A click opens it next to the chat. */
function Picture({ target, alt, taskId }: { target: FileTarget; alt: string; taskId?: string }) {
  const links = useFileLinks();
  const getAddress = links?.getAddress;
  const [address, setAddress] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    getAddress?.(target.path, taskId).then(
      (url) => active && setAddress(url),
      () => {},
    );
    return () => {
      active = false;
    };
  }, [getAddress, target.path, taskId]);
  if (!address) return <FileLink target={target} taskId={taskId}>{alt || target.path}</FileLink>;
  return (
    <button
      type="button"
      title={`Open ${target.path}`}
      onClick={() => links?.open(target, taskId)}
      className="my-1.5 block max-w-full cursor-pointer overflow-hidden rounded-[8px] border"
      style={{ borderColor: 'var(--border)' }}
    >
      <img src={address} alt={alt} onError={() => setAddress(null)} className="max-h-[360px] max-w-full" />
    </button>
  );
}

function decodePath(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

const FENCE_RE = /^\s*(`{3,}|~{3,})\s*([^`]*)$/;
const HEADING_RE = /^\s{0,3}(#{1,6})\s+(.+?)(?:\s+#+)?\s*$/;
const RULE_RE = /^\s*([-*_])(\s*\1){2,}\s*$/;
const ITEM_RE = /^(\s*)([-*+]|\d{1,9}[.)])(\s+)(.*)$/;
const TABLE_RULE_RE = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;

const NOTES: Record<string, { label: string; color: string; Icon: LucideIcon }> = {
  note: { label: 'Note', color: 'var(--ac-fg)', Icon: Info },
  tip: { label: 'Tip', color: 'var(--gr)', Icon: Lightbulb },
  important: { label: 'Important', color: 'var(--ac-fg)', Icon: Info },
  warning: { label: 'Warning', color: 'var(--am)', Icon: TriangleAlert },
  caution: { label: 'Caution', color: 'var(--rd)', Icon: OctagonAlert },
};

const HEADING_CLASSES = [
  'mt-6 mb-2 text-[19px] leading-[1.3] font-semibold tracking-[-0.015em] first:mt-0',
  'mt-6 mb-2 text-[17px] leading-[1.35] font-semibold tracking-[-0.012em] first:mt-0',
  'mt-5 mb-1.5 text-[15px] font-semibold first:mt-0',
];

function splitRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\||(?<!\\)\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((cell) => cell.trim().replaceAll('\\|', '|'));
}

const isTableStart = (lines: readonly string[], i: number) =>
  Boolean(lines[i]?.includes('|') && lines[i + 1]?.includes('|') && TABLE_RULE_RE.test(lines[i + 1]!));

/** A line that ends the paragraph before it. */
function startsBlock(lines: readonly string[], i: number): boolean {
  const line = lines[i]!;
  return (
    !line.trim() ||
    FENCE_RE.test(line) ||
    HEADING_RE.test(line) ||
    RULE_RE.test(line) ||
    ITEM_RE.test(line) ||
    line.startsWith('>') ||
    isTableStart(lines, i)
  );
}

const indentOf = (line: string) => line.length - line.trimStart().length;

/** `inItem` leaves out the space around paragraphs, for lists. */
function renderBlocks(lines: readonly string[], key: string, context: Context, inItem = false): React.ReactNode[] {
  const blocks: React.ReactNode[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const id = `${key}_${i}`;
    if (!line.trim()) {
      i += 1;
      continue;
    }

    const fence = FENCE_RE.exec(line);
    if (fence) {
      const [, marks = '', info = ''] = fence;
      const indent = indentOf(line);
      const code: string[] = [];
      const isEnd = (text: string) => {
        const end = text.trim();
        return end.length >= marks.length && end === marks[0]!.repeat(end.length);
      };
      i += 1;
      while (i < lines.length && !isEnd(lines[i]!)) {
        const text = lines[i]!;
        code.push(text.slice(Math.min(indent, indentOf(text))));
        i += 1;
      }
      // While it is still being written, a diagram is only half there.
      const isDone = i < lines.length;
      i += 1;
      const language = info.trim().split(/\s/)[0] ?? '';
      blocks.push(
        isDone && language.toLowerCase() === 'mermaid' ? (
          <MermaidBlock key={id} code={code.join('\n')} />
        ) : (
          <CodeBlock key={id} language={language} code={code.join('\n')} folds={context.folds} />
        ),
      );
      continue;
    }

    const heading = HEADING_RE.exec(line);
    if (heading) {
      const level = heading[1]!.length;
      blocks.push(
        <div
          key={id}
          role="heading"
          aria-level={level}
          className={HEADING_CLASSES[Math.min(level, 3) - 1]}
          style={{ color: 'var(--text-primary)' }}
        >
          {renderInline(heading[2]!, id, context)}
        </div>,
      );
      i += 1;
      continue;
    }

    if (RULE_RE.test(line)) {
      blocks.push(<hr key={id} className="my-4 border-[var(--border)]" />);
      i += 1;
      continue;
    }

    if (isTableStart(lines, i)) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]!).map((rule) =>
        rule.endsWith(':') ? (rule.startsWith(':') ? 'center' : 'right') : undefined,
      );
      const rows: string[][] = [];
      i += 2;
      while (i < lines.length && lines[i]!.includes('|')) {
        rows.push(splitRow(lines[i]!));
        i += 1;
      }
      blocks.push(
        <DataTable
          key={id}
          align={align}
          head={head.map((cell, c) => renderInline(cell, `${id}_h${c}`, context))}
          rows={rows.map((row, r) => row.map((cell, c) => renderInline(cell, `${id}_${r}_${c}`, context)))}
          text={[head, ...rows].map((row) => row.map((cell) => cell.replace(/`|\*\*/g, '')))}
        />,
      );
      continue;
    }

    const first = ITEM_RE.exec(line);
    if (first) {
      const base = first[1]!.length;
      const isOrdered = /\d/.test(first[2]!);
      const items: string[][] = [];
      let content = 0;
      while (i < lines.length) {
        const text = lines[i]!;
        const item = ITEM_RE.exec(text);
        if (item && item[1]!.length < base + 2 && item[1]!.length >= base && !RULE_RE.test(text)) {
          if (/\d/.test(item[2]!) !== isOrdered) break;
          content = item[1]!.length + item[2]!.length + 1;
          items.push([item[4]!]);
        } else if (!text.trim()) {
          // A blank line only belongs to the list when the list goes on after it.
          let next = i + 1;
          while (next < lines.length && !lines[next]!.trim()) next += 1;
          const after = lines[next];
          if (after === undefined || (indentOf(after) < base + 2 && !ITEM_RE.test(after))) break;
          if (ITEM_RE.test(after) && indentOf(after) < base) break;
          items.at(-1)!.push('');
        } else if (indentOf(text) >= base + 2) {
          items.at(-1)!.push(text.slice(Math.min(content, indentOf(text))));
        } else if (lines[i - 1]!.trim() && !startsBlock(lines, i)) {
          items.at(-1)!.push(text);
        } else break;
        i += 1;
      }
      const List = isOrdered ? 'ol' : 'ul';
      blocks.push(
        <List
          key={id}
          // Numbers go on after a code block between two items.
          start={isOrdered ? parseInt(first[2]!, 10) : undefined}
          className={`space-y-1 pl-[22px] text-[14.5px] leading-[1.6] marker:text-[var(--fa)] ${isOrdered ? 'list-decimal' : 'list-disc'} ${
            inItem ? 'mt-1' : 'my-3'
          }`}
        >
          {items.map((item, n) => {
            const box = /^\[([ xX])\]\s+/.exec(item[0]!);
            const body = box ? [item[0]!.slice(box[0].length), ...item.slice(1)] : item;
            return (
              <li key={n} className={box ? '-ml-[22px] flex list-none gap-[9px]' : undefined}>
                {box && <TaskBox done={box[1] !== ' '} />}
                <div className="min-w-0 flex-1" style={box && box[1] !== ' ' ? { color: 'var(--mu)' } : undefined}>{renderBlocks(body, `${id}_${n}`, context, true)}</div>
              </li>
            );
          })}
        </List>,
      );
      continue;
    }

    if (line.startsWith('>')) {
      const quoted: string[] = [];
      while (i < lines.length && lines[i]!.startsWith('>')) {
        quoted.push(lines[i]!.replace(/^>\s?/, ''));
        i += 1;
      }
      const note = NOTES[/^\[!(\w+)\]\s*$/.exec(quoted[0]!)?.[1]?.toLowerCase() ?? ''];
      blocks.push(
        note ? (
          <div
            key={id}
            role="note"
            aria-label={note.label}
            className="my-4 flex gap-2.5 rounded-[9px] px-3.5 py-2.5"
            style={{ backgroundColor: `color-mix(in srgb, ${note.color}, transparent 90%)` }}
          >
            <note.Icon
              size={16}
              strokeWidth={1.8}
              aria-hidden="true"
              className="mt-[4px] shrink-0"
              style={{ color: note.color }}
            />
            <div className="min-w-0 flex-1">{renderBlocks(quoted.slice(1), id, context)}</div>
          </div>
        ) : (
          <blockquote
            key={id}
            className="my-3 border-l-2 pl-3.5"
            style={{ borderColor: 'var(--l2)', color: 'var(--mu)' }}
          >
            {renderBlocks(quoted, id, context)}
          </blockquote>
        ),
      );
      continue;
    }

    const paragraph = [line];
    i += 1;
    while (i < lines.length && !startsBlock(lines, i)) {
      paragraph.push(lines[i]!);
      i += 1;
    }
    blocks.push(
      <p
        key={id}
        className={`text-[14.5px] leading-[1.62] whitespace-pre-line first:mt-0 last:mb-0 ${inItem ? 'my-1' : 'my-3'}`}
      >
        {renderInline(paragraph.map((part) => part.trim()).join('\n'), id, context)}
      </p>,
    );
  }
  return blocks;
}

function TaskBox({ done }: { done: boolean }) {
  return (
    <span
      role="img"
      aria-label={done ? 'Done' : 'Open'}
      className="mt-[4px] grid h-[16px] w-[16px] shrink-0 place-items-center rounded-[5px] border-[1.5px]"
      style={{
        borderColor: done ? 'var(--gr)' : 'var(--border-strong)',
        backgroundColor: done ? 'var(--gr)' : undefined,
        color: 'var(--bg)',
      }}
    >
      {done && <Check size={10} strokeWidth={3} />}
    </span>
  );
}

export function MarkdownProse({
  content,
  taskId,
  folds,
}: {
  content: string;
  /** The task the text comes from, where that is not the open one. */
  taskId?: string;
  /** Shortens long code, for messages. */
  folds?: boolean;
}) {
  const links = useFileLinks();
  const blocks = useMemo(
    () => renderBlocks(content.replace(/\r\n/g, '\n').split('\n'), 'b', { links, taskId, folds }),
    [content, links, taskId, folds],
  );
  return <div className="min-w-0 break-words">{blocks}</div>;
}

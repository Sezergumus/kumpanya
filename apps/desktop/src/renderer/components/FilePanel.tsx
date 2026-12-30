import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Code, ExternalLink, Eye, FileQuestion, FileText, FolderOpen, SquarePen } from 'lucide-react';
import { isArtifactPath, type FileContent } from '@kumpanya/protocol';
import type { DaemonClient } from '../lib/client';
import { nameOf, toFileAddress } from '../lib/fileLinks';
import { highlightCodeLine, isKnownLanguage } from '../lib/highlight';
import { MarkdownProse } from '../lib/markdown';
import { Button, IconButton } from './Button';
import { FileIcon } from './FileIcon';
import { MermaidBlock } from './MermaidBlock';
import { NotebookView } from './NotebookView';
import { SheetsView, WordView } from './OfficeViews';
import type { Notify } from './Messages';

const REFRESH_MS = 1500;
const MAX_LINES = 10_000;
/** Lines are drawn in groups, so the window can skip those out of sight. */
const LINES_PER_GROUP = 200;
const LINE_HEIGHT = 20;

/** A file next to the conversation. Follows the file while a bot changes it. */
export function FilePanel({
  client,
  taskId,
  path,
  line,
  request,
  onNotify,
}: {
  client: DaemonClient;
  taskId: string;
  path: string;
  line?: number;
  /** Goes up each time the user opens this file again. */
  request: number;
  onNotify: Notify;
}) {
  const [file, setFile] = useState<FileContent | null>(null);
  const [error, setError] = useState<string | null>(null);
  /** The version that turned out not to be playable. */
  const [unplayable, setUnplayable] = useState<number | null>(null);
  const [folder, setFolder] = useState<string | null>(null);
  const isPage = /\.html?$/i.test(path);
  const canPreview = isPage || /\.(mdx?|svg|csv|ipynb|mmd|mermaid)$/i.test(path);
  // Programs and scripts must never start from here.
  const canOpenOutside = isArtifactPath(path);
  const [showCode, setShowCode] = useState(!canPreview || line !== undefined);
  const host = window.kumpanyaHost;

  useEffect(() => {
    if (line !== undefined) setShowCode(true);
  }, [line, request]);

  useEffect(() => {
    let active = true;
    let timer: number | undefined;
    let version: number | undefined;
    const load = async () => {
      try {
        const next = await client.rpc('file.read', { taskId, path, knownVersion: version });
        if (!active) return;
        if (next) {
          version = next.version;
          setFile(next);
        }
        setError(null);
      } catch (err) {
        if (!active) return;
        version = undefined;
        setError(err instanceof Error ? err.message : 'Could not read the file.');
      }
      if (active) timer = window.setTimeout(() => void load(), REFRESH_MS);
    };
    void load();
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [client, taskId, path]);

  const root = file?.root;
  useEffect(() => {
    if (!root || !host) return;
    let active = true;
    void host.shareFolder(root).then((url) => active && setFolder(url));
    return () => {
      active = false;
    };
  }, [host, root]);

  const address = file && folder ? toFileAddress(folder, file) : null;

  const openOutside = async (target: string) => {
    const problem = await host?.openPath(target);
    if (problem) onNotify(problem, 'error');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="flex h-[44px] shrink-0 items-center gap-1 border-b pr-2 pl-3.5"
        style={{ borderColor: 'var(--ln)' }}
      >
        <span className="mr-1 shrink-0" style={{ color: 'var(--mu)' }}>
          <FileIcon path={path} size={15} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[13px]" title={file?.absolutePath ?? path}>
          <span className="font-medium" style={{ color: 'var(--ink)' }}>
            {nameOf(path)}
          </span>
          {path.includes('/') && (
            <span className="ml-2 text-[12px]" style={{ color: 'var(--mu)' }}>
              {path.slice(0, path.lastIndexOf('/'))}
            </span>
          )}
        </span>
        {canPreview && (
          <IconButton
            active={showCode}
            aria-pressed={showCode}
            title={showCode ? 'Show preview' : 'Show source'}
            aria-label={showCode ? 'Show preview' : 'Show source'}
            onClick={() => setShowCode(!showCode)}
          >
            {showCode ? <Eye size={15} strokeWidth={1.7} /> : <Code size={15} strokeWidth={1.7} />}
          </IconButton>
        )}
        {file && host && (
          <>
            {file.text !== undefined && (
              <IconButton
                title="Open in editor"
                aria-label="Open in editor"
                onClick={() =>
                  void host.openInEditor(file.absolutePath, 'code').then((res) => {
                    if (!res.ok) onNotify(res.error ?? 'Could not open the editor', 'error');
                  })
                }
              >
                <SquarePen size={14} strokeWidth={1.7} />
              </IconButton>
            )}
            <IconButton
              title="Show in folder"
              aria-label="Show in folder"
              onClick={() => void host.showInFolder(file.absolutePath)}
            >
              <FolderOpen size={15} strokeWidth={1.7} />
            </IconButton>
            {canOpenOutside && (
              <IconButton
                title={isPage ? 'Open in your browser' : 'Open with its app'}
                aria-label={isPage ? 'Open in your browser' : 'Open with its app'}
                onClick={() => void openOutside(file.absolutePath)}
              >
                <ExternalLink size={14} strokeWidth={1.7} />
              </IconButton>
            )}
          </>
        )}
      </div>

      {error ? (
        <Empty icon={<FileQuestion size={20} strokeWidth={1.5} />} text={error} />
      ) : !file ? null : file.kind === 'binary' || unplayable === file.version ? (
        <Empty icon={<FileText size={20} strokeWidth={1.5} />} text="This file cannot be shown here.">
          {host && canOpenOutside && (
            <Button variant="secondary" size="sm" onClick={() => void openOutside(file.absolutePath)}>
              Open with its app
            </Button>
          )}
        </Empty>
      ) : showCode && file.text !== undefined ? (
        <CodeText file={file} line={line} request={request} />
      ) : isPage ? (
        address && (
          <iframe
            key={address}
            title={nameOf(path)}
            src={address}
            sandbox="allow-scripts allow-forms"
            // Pages without a background expect a white one.
            className="min-h-0 w-full flex-1 border-0 bg-white"
          />
        )
      ) : file.kind === 'pdf' ? (
        // No sandbox: the viewer does not start in one. Only PDF files are served this way.
        address && <iframe key={address} title={nameOf(path)} src={`${address}#navpanes=0`} className="min-h-0 w-full flex-1 border-0" />
      ) : file.kind === 'video' ? (
        <div className="grid min-h-0 flex-1 place-items-center p-4">
          {address && (
            <video
              key={address}
              src={address}
              controls
              onError={() => setUnplayable(file.version)}
              className="max-h-full max-w-full rounded-[8px]"
            />
          )}
        </div>
      ) : file.kind === 'audio' ? (
        <div className="grid min-h-0 flex-1 place-items-center p-6">
          {address && (
            <audio
              key={address}
              src={address}
              controls
              onError={() => setUnplayable(file.version)}
              className="w-full max-w-[460px]"
            />
          )}
        </div>
      ) : file.kind === 'word' ? (
        <WordView title={nameOf(path)} html={file.html ?? ''} />
      ) : file.kind === 'sheets' ? (
        <SheetsView sheets={file.sheets ?? []} />
      ) : file.kind === 'image' ? (
        <div className="grid min-h-0 flex-1 place-items-center overflow-auto p-5">
          {address && <img src={address} alt={nameOf(path)} className="max-h-full max-w-full object-contain" />}
        </div>
      ) : /\.ipynb$/i.test(path) ? (
        <NotebookView text={file.text ?? ''} />
      ) : /\.(mmd|mermaid)$/i.test(path) ? (
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-2">
          <MermaidBlock code={file.text ?? ''} />
        </div>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5" style={{ color: 'var(--ink)' }}>
          <div className="mx-auto max-w-[720px]">
            <MarkdownProse content={file.text ?? ''} />
          </div>
        </div>
      )}
    </div>
  );
}

function Empty({
  icon,
  text,
  children,
}: {
  icon: React.ReactNode;
  text: string;
  children?: React.ReactNode;
}) {
  return (
    <div
      className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 px-8 text-center text-[13px]"
      style={{ color: 'var(--mu)' }}
    >
      <span style={{ color: 'var(--fa)' }}>{icon}</span>
      <p className="max-w-[300px] break-words">{text}</p>
      {children}
    </div>
  );
}

function CodeText({ file, line, request }: { file: FileContent; line?: number; request: number }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const { groups, isCut } = useMemo(() => {
    const lines = (file.text ?? '').split(/\r?\n/);
    const shown = lines.slice(0, MAX_LINES);
    const parts: string[][] = [];
    for (let i = 0; i < shown.length; i += LINES_PER_GROUP) parts.push(shown.slice(i, i + LINES_PER_GROUP));
    return { groups: parts, isCut: Boolean(file.truncated) || lines.length > MAX_LINES };
  }, [file]);
  const language = (/\.([^./]+)$/.exec(file.path)?.[1] ?? nameOf(file.path)).toLowerCase();
  const isPlain = !isKnownLanguage(language);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && line) el.scrollTop = Math.max(0, (line - 1) * LINE_HEIGHT - el.clientHeight / 3);
  }, [line, request]);

  return (
    <div ref={scrollRef} className="min-h-0 flex-1 overflow-auto">
      <div className="no-ligatures w-max min-w-full pb-4 font-mono text-[12.5px]" style={{ color: 'var(--ink)' }}>
        {groups.map((lines, g) => (
          <div
            key={g}
            style={{
              contentVisibility: 'auto',
              containIntrinsicSize: `auto ${lines.length * LINE_HEIGHT}px`,
            }}
          >
            {lines.map((text, i) => {
              const number = g * LINES_PER_GROUP + i + 1;
              return (
                <div
                  key={number}
                  className="flex whitespace-pre"
                  style={{
                    height: LINE_HEIGHT,
                    lineHeight: `${LINE_HEIGHT}px`,
                    backgroundColor: number === line ? 'var(--accent-soft)' : undefined,
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="w-[52px] shrink-0 pr-4 text-right tabular-nums select-none"
                    style={{ color: 'var(--fa)' }}
                  >
                    {number}
                  </span>
                  <span className="pr-4">{isPlain ? text || ' ' : highlightCodeLine(text, language)}</span>
                </div>
              );
            })}
          </div>
        ))}
      </div>
      {isCut && (
        <p className="px-4 pb-4 text-[12.5px]" style={{ color: 'var(--mu)' }}>
          Only the start of this file is shown.
        </p>
      )}
    </div>
  );
}

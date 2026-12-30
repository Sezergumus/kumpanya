import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { Artifact } from '@kumpanya/protocol';
import { FileIcon } from '../components/FileIcon';
import type { DaemonClient } from './client';

export interface FileTarget {
  path: string;
  line?: number;
}

export interface FileLinks {
  files: readonly string[];
  /** Paths of artifacts, newest first. */
  recent: readonly string[];
  /** The file a piece of text names, or null when there is no such file. */
  resolve: (text: string) => FileTarget | null;
  /** `taskId` is the task the text comes from, where that is not the open one. */
  open: (target: FileTarget, taskId?: string) => void;
  /** Where a picture can be loaded from. */
  getAddress: (path: string, taskId?: string) => Promise<string>;
}

const FileLinksContext = createContext<FileLinks | null>(null);
export const FileLinksProvider = FileLinksContext.Provider;
export const useFileLinks = () => useContext(FileLinksContext);

/** What a bot writes for a file: a path or a name, maybe with a line. */
const FILE_TEXT_RE =
  /(?<![\p{L}\p{N}_/\\.:@-])(?:[A-Za-z]:[\\/]|\.{0,2}[\\/])?(?:[\p{L}\p{N}_.@()[\]-]+[\\/])*[\p{L}\p{N}_.@()[\]-]*[\p{L}\p{N}_)\]]\.[A-Za-z][A-Za-z0-9]{0,7}(?::\d+(?::\d+)?)?(?![\p{L}\p{N}_/\\-])/gu;

export interface FileIndex {
  files: readonly string[];
  resolve: FileLinks['resolve'];
}

interface Folder {
  root: string;
  files: readonly string[];
}

export function buildFileIndex(folders: readonly Folder[]): FileIndex {
  const files = [...new Set(folders.flatMap((folder) => folder.files))];
  const exact = new Set(files);
  const byName = new Map<string, string[]>();
  for (const file of files) {
    const name = nameOf(file);
    const same = byName.get(name);
    if (same) same.push(file);
    else byName.set(name, [file]);
  }
  const bases = folders.map(({ root }) => `${root.replaceAll('\\', '/').replace(/\/$/, '')}/`.toLowerCase());

  const resolve = (text: string): FileTarget | null => {
    if (text.length > 400 || text.includes('\n')) return null;
    const at = /(?::(\d+)(?::\d+)?|#L(\d+)(?:-L?\d+)?)$/.exec(text);
    let file = (at ? text.slice(0, at.index) : text).trim().replaceAll('\\', '/');
    if (/^\/[A-Za-z]:\//.test(file)) file = file.slice(1);
    const base = bases.find((b) => b.length > 1 && file.toLowerCase().startsWith(b));
    if (base) file = file.slice(base.length);
    file = file.replace(/^(\.\/)+/, '');
    if (!file) return null;
    const line = at ? Number(at[1] ?? at[2]) : undefined;
    if (exact.has(file)) return { path: file, line };
    // Bots often leave out the folder. That is fine as long as only one file can be meant.
    const matches = (byName.get(nameOf(file)) ?? []).filter((f) => f.endsWith(`/${file}`));
    return matches.length === 1 ? { path: matches[0]!, line } : null;
  };
  return { files, resolve };
}

export function toFileAddress(folder: string, file: { path: string; version: number }): string {
  return `${folder}${file.path.split('/').map(encodeURIComponent).join('/')}?v=${file.version}`;
}

export function nameOf(file: string): string {
  return file.slice(file.lastIndexOf('/') + 1);
}

const EMPTY_INDEX = buildFileIndex([]);
const LIVE_REFRESH_MS = 4000;

export type FileSource = { taskId: string } | { projectId: string };

/** The files of these places together. Reads them again when `version` changes, and while a bot works. */
export function useFileIndex(
  client: DaemonClient | null,
  sources: readonly FileSource[],
  version: string,
  live: boolean,
): FileIndex {
  const key = sources.length > 0 ? JSON.stringify(sources) : '';
  const [loaded, setLoaded] = useState<{ key: string; index: FileIndex } | null>(null);
  const last = useRef('');

  useEffect(() => {
    if (!client || !key) return;
    let active = true;
    const load = async () => {
      try {
        const places = JSON.parse(key) as FileSource[];
        const folders = await Promise.all(places.map((place) => client.rpc('file.list', place)));
        const text = JSON.stringify([key, folders]);
        if (!active || text === last.current) return;
        last.current = text;
        setLoaded({ key, index: buildFileIndex(folders) });
      } catch {
        // Without a list nothing is highlighted, and the next change tries again.
      }
    };
    void load();
    const timer = live ? window.setInterval(() => void load(), LIVE_REFRESH_MS) : undefined;
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [client, key, version, live]);

  return loaded?.key === key ? loaded.index : EMPTY_INDEX;
}

export function useFileOpener(
  index: FileIndex,
  /** One list for each task on screen. */
  artifacts: readonly (readonly Artifact[])[],
  onOpen: FileLinks['open'],
  onGetAddress: FileLinks['getAddress'],
): FileLinks {
  const latest = useRef({ onOpen, onGetAddress });
  latest.current = { onOpen, onGetAddress };
  const open = useCallback<FileLinks['open']>((target, taskId) => latest.current.onOpen(target, taskId), []);
  const getAddress = useCallback<FileLinks['getAddress']>(
    (path, taskId) => latest.current.onGetAddress(path, taskId),
    [],
  );
  const paths = artifacts
    .flat()
    .sort((a, b) => b.at.localeCompare(a.at))
    .map((a) => a.path)
    .join('\0');
  return useMemo(() => {
    const files = new Set(index.files);
    const recent = [...new Set(paths.split('\0'))].filter((path) => files.has(path));
    return { ...index, recent, open, getAddress };
  }, [index, paths, open, getAddress]);
}

export function FileLink({
  target,
  taskId,
  isName = true,
  children,
}: {
  target: FileTarget;
  taskId?: string;
  /** False when the text is not the name of the file. */
  isName?: boolean;
  children: React.ReactNode;
}) {
  const links = useFileLinks();
  return (
    <button
      type="button"
      title={`Open ${target.path}`}
      onClick={() => links?.open(target, taskId)}
      className={`kumpanya-file-link ${isName ? 'no-ligatures font-mono text-[0.88em]' : ''}`}
    >
      <span className="mr-[4px] inline-block align-[-2px]">
        <FileIcon path={target.path} size={13} />
      </span>
      {children}
    </button>
  );
}

/** Text with the files in it made clickable. */
export function linkFiles(
  text: string,
  links: FileLinks | null,
  keyPrefix: string,
  taskId?: string,
): React.ReactNode[] {
  if (!links || !text.includes('.')) return [text];
  const nodes: React.ReactNode[] = [];
  let end = 0;
  for (const match of text.matchAll(FILE_TEXT_RE)) {
    // A bracket in front can belong to the sentence or, in some frameworks, to the name.
    const name = links.resolve(match[0]) ? match[0] : match[0].replace(/^[([]+/, '');
    const target = links.resolve(name);
    if (!target) continue;
    const start = match.index + match[0].length - name.length;
    if (start > end) nodes.push(text.slice(end, start));
    nodes.push(
      <FileLink key={`${keyPrefix}_f${match.index}`} target={target} taskId={taskId}>
        {name}
      </FileLink>,
    );
    end = match.index + match[0].length;
  }
  if (end < text.length) nodes.push(text.slice(end));
  return nodes;
}

import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Columns2, ExternalLink, X } from 'lucide-react';
import type { Artifact } from '@kumpanya/protocol';
import { nameOf, useFileLinks } from '../lib/fileLinks';
import { Button, IconButton } from './Button';
import { FileIcon } from './FileIcon';

export const PAGE_RE = /\.html?$/i;
export const PICTURE_RE = /\.(png|jpe?g|gif|webp|svg)$/i;
const MAX_VERSIONS = 6;
/** Pages are laid out for a normal window and then made smaller. */
const PAGE_WIDTH = 1280;

/** Pages or pictures one run made, when there is more than one to choose from. */
export function findVersions(artifacts: readonly Artifact[] | undefined, runId: string): string[] {
  const made = (artifacts ?? []).filter((a) => a.runId === runId).map((a) => a.path);
  const pages = made.filter((path) => PAGE_RE.test(path));
  // Next to a page, pictures are most likely parts of it.
  const found = pages.length > 0 ? pages : made.filter((path) => PICTURE_RE.test(path));
  return found.length > 1 ? found.slice(0, MAX_VERSIONS) : [];
}

function useAddresses(paths: readonly string[], version: unknown): Record<string, string> {
  const getAddress = useFileLinks()?.getAddress;
  const [addresses, setAddresses] = useState<Record<string, string>>({});
  const key = paths.join('\0');
  useEffect(() => {
    let active = true;
    for (const path of key.split('\0')) {
      getAddress?.(path).then(
        (url) => active && setAddresses((prev) => (prev[path] === url ? prev : { ...prev, [path]: url })),
        () => {},
      );
    }
    return () => {
      active = false;
    };
  }, [getAddress, key, version]);
  return addresses;
}

export function Preview({ path, address, live = false }: { path: string; address?: string; live?: boolean }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });
  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setBox({ width: el.clientWidth, height: el.clientHeight }));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const scale = Math.min(1, box.width / PAGE_WIDTH);
  return (
    <div ref={boxRef} className="relative h-full w-full overflow-hidden">
      {!address || box.width === 0 ? null : PAGE_RE.test(path) ? (
        <iframe
          title={nameOf(path)}
          src={address}
          loading="lazy"
          sandbox="allow-scripts allow-forms"
          scrolling={live ? undefined : 'no'}
          tabIndex={live ? undefined : -1}
          className={`absolute top-0 left-0 origin-top-left border-0 bg-white ${live ? '' : 'pointer-events-none'}`}
          style={{
            width: box.width / scale,
            height: box.height / scale,
            transform: `scale(${scale})`,
          }}
        />
      ) : (
        <img src={address} alt={nameOf(path)} loading="lazy" className="h-full w-full object-contain" />
      )}
    </div>
  );
}

/** Small previews under the message of the bot that made them. */
export function Versions({
  paths,
  version,
  onUse,
}: {
  paths: readonly string[];
  /** The files are looked up again when this changes. */
  version: unknown;
  onUse: (path: string) => void;
}) {
  const links = useFileLinks();
  const addresses = useAddresses(paths, version);
  const [comparing, setComparing] = useState(false);
  // Files that were deleted or taken back since.
  const shown = paths.filter((path) => links?.files.includes(path));
  if (shown.length < 2) return null;

  return (
    <section aria-label="Versions" className="my-4">
      <div className="mb-2 flex h-[28px] items-center gap-2">
        <span className="flex-1 text-[13px]" style={{ color: 'var(--mu)' }}>
          {shown.length} {PAGE_RE.test(shown[0]!) ? 'pages' : 'pictures'}
        </span>
        <Button size="sm" onClick={() => setComparing(true)}>
          <Columns2 size={14} strokeWidth={1.7} />
          <span>Compare</span>
        </Button>
      </div>
      <div className="grid grid-cols-[repeat(auto-fill,minmax(168px,1fr))] gap-3">
        {shown.map((path) => (
          <button
            key={path}
            type="button"
            title={`Open ${path}`}
            onClick={() => links?.open({ path })}
            className="group/version min-w-0 text-left"
          >
            <span
              className="block aspect-[16/10] overflow-hidden rounded-[8px] border transition-colors group-hover/version:border-[var(--fa)]"
              style={{ borderColor: 'var(--l2)', backgroundColor: 'var(--pn)' }}
            >
              <Preview path={path} address={addresses[path]} />
            </span>
            <span className="mt-1.5 block truncate text-[12px]" style={{ color: 'var(--ink)' }}>
              {nameOf(path)}
            </span>
          </button>
        ))}
      </div>
      {comparing && (
        <CompareDialog
          paths={shown}
          version={version}
          onOpen={(path) => {
            setComparing(false);
            links?.open({ path });
          }}
          onUse={(path) => {
            setComparing(false);
            onUse(path);
          }}
          onClose={() => setComparing(false)}
        />
      )}
    </section>
  );
}

/** All versions side by side over the whole window. The pages work, so they can be tried out. */
function CompareDialog({
  paths,
  version,
  onOpen,
  onUse,
  onClose,
}: {
  paths: readonly string[];
  version: unknown;
  onOpen: (path: string) => void;
  onUse: (path: string) => void;
  onClose: () => void;
}) {
  const addresses = useAddresses(paths, version);
  const latest = useRef(onClose);
  latest.current = onClose;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      latest.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);
  const columns = paths.length === 2 || paths.length === 4 ? 2 : 3;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Compare versions"
      // The title bar of the window takes the clicks at the very top.
      className="fixed inset-0 z-[90] flex flex-col px-5 pt-[44px] pb-5"
      style={{ backgroundColor: 'var(--bg)', color: 'var(--ink)' }}
    >
      <div className="mb-3 flex h-[32px] shrink-0 items-center">
        <h2 className="flex-1 text-[15px] font-semibold">Compare</h2>
        <IconButton autoFocus title="Close" aria-label="Close comparison" onClick={onClose}>
          <X size={16} strokeWidth={1.7} />
        </IconButton>
      </div>
      <div
        className="grid min-h-0 flex-1 auto-rows-fr gap-4"
        style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}
      >
        {paths.map((path) => (
          <section key={path} aria-label={path} className="flex min-h-0 min-w-0 flex-col">
            <div className="mb-2 flex h-8 shrink-0 items-center gap-1.5">
              <span className="shrink-0" style={{ color: 'var(--mu)' }}>
                <FileIcon path={path} size={16} />
              </span>
              <span className="min-w-0 flex-1 truncate text-[13px] font-medium" title={path}>
                {nameOf(path)}
              </span>
              <IconButton title="Open next to the chat" aria-label={`Open ${path}`} onClick={() => onOpen(path)}>
                <ExternalLink size={14} strokeWidth={1.7} />
              </IconButton>
              <Button size="sm" onClick={() => onUse(path)}>
                Use this one
              </Button>
            </div>
            <div
              className="min-h-0 flex-1 overflow-hidden rounded-[8px] border"
              style={{ borderColor: 'var(--l2)', backgroundColor: 'var(--pn)' }}
            >
              <Preview path={path} address={addresses[path]} live />
            </div>
          </section>
        ))}
      </div>
    </div>,
    document.body,
  );
}

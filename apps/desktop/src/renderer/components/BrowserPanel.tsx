import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, ExternalLink, Globe, LoaderCircle, RotateCw } from 'lucide-react';
import type { BrowserState } from '../env';
import { IconButton } from './Button';
import type { Notify } from './Messages';

/** Text that is not an address becomes a web search, as in any browser. */
function toAddress(input: string): string {
  const isAddress =
    !/\s/.test(input) &&
    (/^[a-z][a-z0-9+.-]*:\/\//i.test(input) || /^(localhost|\[::1\]|[^/]+\.[^/.]+)(:\d+)?([/?#]|$)/i.test(input));
  return isAddress ? input : `https://www.google.com/search?q=${encodeURIComponent(input)}`;
}

/**
 * Shows a task's page. The page is a native view that main draws on top of the
 * window, so this component only reserves the space and reports where it is.
 */
export function BrowserPanel({
  taskId,
  onNotify,
}: {
  taskId: string;
  onNotify: Notify;
}) {
  const api = window.kumpanyaHost?.browser;
  const areaRef = useRef<HTMLDivElement>(null);
  const addressRef = useRef<HTMLInputElement>(null);
  const [state, setState] = useState<BrowserState | null>(null);
  const [address, setAddress] = useState<string | null>(null);

  useEffect(() => {
    if (!api) return;
    setState(null);
    setAddress(null);
    let active = true;
    void api.getState(taskId).then((next) => {
      if (!active) return;
      setState(next);
      if (!next.url) addressRef.current?.focus();
    });
    const unsubscribe = api.onState((next) => {
      if (next.taskId === taskId) setState(next);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, [api, taskId]);

  const hasPage = Boolean(state?.url) && !state?.error;

  useEffect(() => {
    const area = areaRef.current;
    if (!api || !area) return;
    let last = '';
    const place = () => {
      // The native view covers everything, so step aside for menus, dialogs and a sliding panel.
      const covered =
        document.querySelector('.fixed.inset-0') !== null || area.closest('[data-sliding]') !== null;
      const box = area.getBoundingClientRect();
      const target =
        covered || !hasPage
          ? null
          : { taskId, bounds: { x: box.x, y: box.y, width: box.width, height: box.height } };
      const key = JSON.stringify(target);
      if (key === last) return;
      last = key;
      void api.show(target);
    };
    place();
    const resize = new ResizeObserver(place);
    resize.observe(area);
    const overlays = new MutationObserver(place);
    overlays.observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['data-sliding'],
    });
    window.addEventListener('resize', place);
    return () => {
      resize.disconnect();
      overlays.disconnect();
      window.removeEventListener('resize', place);
      void api.show(null);
    };
  }, [api, taskId, hasPage]);

  if (!api) return null;

  const open = async () => {
    const next = (address ?? '').trim();
    if (!next) return;
    addressRef.current?.blur();
    const result = await api.navigate(taskId, toAddress(next));
    if (result.ok) setAddress(null);
    else onNotify(result.error ?? 'Could not open the address', 'error');
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div
        className="flex h-[44px] shrink-0 items-center gap-1 border-b px-2"
        style={{ borderColor: 'var(--ln)' }}
      >
        <IconButton
          title="Back"
          aria-label="Back"
          disabled={!state?.canGoBack}
          onClick={() => void api.command(taskId, 'back')}
        >
          <ArrowLeft size={16} strokeWidth={1.7} />
        </IconButton>
        <IconButton
          title="Forward"
          aria-label="Forward"
          disabled={!state?.canGoForward}
          onClick={() => void api.command(taskId, 'forward')}
        >
          <ArrowRight size={16} strokeWidth={1.7} />
        </IconButton>
        <IconButton
          title={state?.loading ? 'Stop' : 'Reload'}
          aria-label={state?.loading ? 'Stop loading' : 'Reload'}
          disabled={!state?.url}
          onClick={() => void api.command(taskId, state?.loading ? 'stop' : 'reload')}
        >
          {state?.loading ? (
            <LoaderCircle size={14} strokeWidth={1.7} className="kumpanya-spin" />
          ) : (
            <RotateCw size={14} strokeWidth={1.7} />
          )}
        </IconButton>
        <form
          className="min-w-0 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            void open();
          }}
        >
          <input
            ref={addressRef}
            type="text"
            spellCheck={false}
            aria-label="Address"
            value={address ?? state?.url ?? ''}
            placeholder="Search or enter a URL"
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setAddress(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Escape') return;
              e.stopPropagation();
              setAddress(null);
              e.currentTarget.blur();
            }}
            className="no-ligatures h-[28px] w-full rounded-[8px] border px-2.5 font-mono text-[12px] outline-none placeholder:text-[var(--fa)] focus:border-[var(--ac)]"
            style={{ backgroundColor: 'var(--in)', borderColor: 'var(--l2)', color: 'var(--ink)' }}
          />
        </form>
        <IconButton
          title="Open in your browser"
          aria-label="Open in your browser"
          disabled={!state?.url}
          onClick={() => void api.command(taskId, 'openExternal')}
        >
          <ExternalLink size={14} strokeWidth={1.7} />
        </IconButton>
      </div>

      <div ref={areaRef} className="flex min-h-0 flex-1 items-center justify-center px-8 text-center">
        {!hasPage && (
          <div className="max-w-[300px] text-[13px] leading-[1.5]" style={{ color: 'var(--mu)' }}>
            <Globe size={20} strokeWidth={1.7} className="mx-auto mb-2.5" style={{ color: 'var(--fa)' }} />
            {state?.error
              ? `The page did not load: ${state.error}`
              : 'Open your app or any page here. The agent in this task can use it too.'}
          </div>
        )}
      </div>
    </div>
  );
}

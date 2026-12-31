import React, { useState } from 'react';
import { Download, Sparkles, X } from 'lucide-react';
import { markVersionSeen, readUnseenVersion, useUpdateState } from '../lib/updates';
import { Button, IconButton } from './Button';

/** Above the footer of the sidebar: a new version waits, or one has just been installed. */
export function UpdateRow({ onOpenAbout }: { onOpenAbout: () => void }) {
  const update = useUpdateState();
  const [unseen, setUnseen] = useState(readUnseenVersion);
  const isReady = update.status === 'ready';
  if (!isReady && !unseen) return null;

  const close = () => {
    markVersionSeen();
    setUnseen(null);
  };
  const Icon = isReady ? Download : Sparkles;
  return (
    <div
      role="status"
      className="flex h-11 shrink-0 items-center gap-2 border-t pr-2 pl-4 text-[13px]"
      style={{ borderColor: 'var(--ln)', color: 'var(--ink)' }}
    >
      <Icon size={16} strokeWidth={1.7} className="shrink-0" style={{ color: 'var(--ac-fg)' }} />
      <button
        type="button"
        className="min-w-0 flex-1 truncate text-left hover:underline"
        onClick={() => {
          if (!isReady) close();
          onOpenAbout();
        }}
      >
        {isReady ? `Version ${update.next} is ready` : `New in version ${unseen}`}
      </button>
      {isReady ? (
        <Button size="sm" onClick={() => void window.kumpanyaHost?.updates.install()}>
          Restart
        </Button>
      ) : (
        <IconButton size="sm" onClick={close} aria-label="Close">
          <X size={14} strokeWidth={1.7} />
        </IconButton>
      )}
    </div>
  );
}

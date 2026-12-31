import React from 'react';
import { HardDrive, X } from 'lucide-react';
import { formatSize } from '../lib/storage';
import { IconButton } from './Button';

/** Above the footer of the sidebar, once Kumpanya takes more space than the user wants. */
export function StorageRow({ size, onOpen, onClose }: { size: number; onOpen: () => void; onClose: () => void }) {
  return (
    <div
      role="status"
      className="flex h-11 shrink-0 items-center gap-2 border-t pr-2 pl-4 text-[13px]"
      style={{ borderColor: 'var(--ln)', color: 'var(--ink)' }}
    >
      <HardDrive size={16} strokeWidth={1.7} className="shrink-0" style={{ color: 'var(--am)' }} />
      <button
        type="button"
        className="min-w-0 flex-1 truncate text-left hover:underline"
        onClick={() => {
          onClose();
          onOpen();
        }}
      >
        Kumpanya uses {formatSize(size)}
      </button>
      <IconButton size="sm" onClick={onClose} aria-label="Close">
        <X size={14} strokeWidth={1.7} />
      </IconButton>
    </div>
  );
}

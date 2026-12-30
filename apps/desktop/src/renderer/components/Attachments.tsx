import React, { useRef } from 'react';
import { File as FileIcon, Image as ImageIcon, Paperclip, X } from 'lucide-react';
import { addDraftFiles, removeDraftFile, useDraftFiles } from '../lib/drafts';
import { IconButton } from './Button';

const IMAGE_PATTERN = /\.(png|jpe?g|gif|webp|bmp|svg|avif)$/i;
/** The daemon accepts 10 MB per request and base64 adds a third. */
const MAX_PASTED_BYTES = 7 * 1024 * 1024;

export type SavePastedFile = (name: string, dataBase64: string) => Promise<string>;

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error ?? new Error('Could not read the file'));
    reader.readAsDataURL(file);
  });
}

export function useAttachments(
  draftKey: string,
  onSavePasted: SavePastedFile,
  onNotify: (msg: string) => void,
) {
  const files = useDraftFiles(draftKey);

  const addFiles = async (list: Iterable<File>) => {
    for (const file of list) {
      try {
        // Files from disk have a path. A pasted screenshot has only its content.
        let path = window.pergelHost?.getPathForFile(file) ?? '';
        if (!path) {
          if (file.size > MAX_PASTED_BYTES) throw new Error(`${file.name} is larger than 7 MB`);
          path = await onSavePasted(file.name || 'image.png', await toBase64(file));
        }
        addDraftFiles(draftKey, [path]);
      } catch (err) {
        onNotify(err instanceof Error ? err.message : 'Could not attach the file');
      }
    }
  };

  const onPaste = (e: React.ClipboardEvent) => {
    // Office apps put a picture next to copied text. The text is what was meant.
    if (e.clipboardData.files.length === 0 || e.clipboardData.getData('text/plain')) return;
    e.preventDefault();
    void addFiles(Array.from(e.clipboardData.files));
  };

  return { files, addFiles, onPaste, remove: (path: string) => removeDraftFile(draftKey, path) };
}

export function AttachButton({ onFiles }: { onFiles: (files: File[]) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <>
      <IconButton title="Attach files" aria-label="Attach files" onClick={() => inputRef.current?.click()}>
        <Paperclip size={14} strokeWidth={1.7} />
      </IconButton>
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          onFiles(Array.from(e.target.files ?? []));
          e.target.value = '';
        }}
      />
    </>
  );
}

export function AttachmentChips({
  files,
  onRemove,
  className = '',
}: {
  files: readonly string[];
  onRemove?: (path: string) => void;
  className?: string;
}) {
  if (files.length === 0) return null;
  return (
    <div className={`flex flex-wrap gap-1.5 ${className}`}>
      {files.map((path) => {
        const name = path.split(/[\\/]/).pop() || path;
        const Icon = IMAGE_PATTERN.test(name) ? ImageIcon : FileIcon;
        return (
          <span
            key={path}
            title={path}
            className="inline-flex h-[26px] max-w-[240px] items-center gap-1.5 rounded-[7px] border px-2 text-[12.5px]"
            style={{ backgroundColor: 'var(--pn)', borderColor: 'var(--ln)', color: 'var(--ink)' }}
          >
            <Icon size={13} strokeWidth={1.6} className="shrink-0" style={{ color: 'var(--mu)' }} />
            <span className="truncate">{name}</span>
            {onRemove && (
              <button
                type="button"
                aria-label={`Remove ${name}`}
                onClick={() => onRemove(path)}
                className="-mr-1 inline-flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] transition-colors hover:bg-[var(--hv)]"
                style={{ color: 'var(--mu)' }}
              >
                <X size={12} strokeWidth={1.8} />
              </button>
            )}
          </span>
        );
      })}
    </div>
  );
}

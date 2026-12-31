import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, ImagePlus, MessageSquare } from 'lucide-react';
import type { OwnTheme } from '@kumpanya/protocol';
import { getThemeInfo, THEME_GROUPS, type AnyThemeId } from '../lib/look';
import { getOwnThemes } from '../lib/ownThemes';
import { copyTheme, createFromPicture } from '../lib/themeFiles';
import { Button } from './Button';

/** Where a new theme starts. All ways lead to the same editor. */
export function CreateThemeDialog({
  renderPreview,
  onCreate,
  onDescribe,
  onClose,
}: {
  renderPreview: (id: AnyThemeId) => React.ReactNode;
  onCreate: (theme: OwnTheme) => void;
  /** Opens the talk with the theme maker. */
  onDescribe: () => void;
  onClose: () => void;
}) {
  const titleId = useId();
  const [copies, setCopies] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => boxRef.current?.focus(), [copies]);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onClose();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [onClose]);

  const ways = [
    {
      icon: ImagePlus,
      title: 'From a picture',
      text: 'The colors come from your picture. Wide ones work best.',
      onClick: () => fileRef.current?.click(),
    },
    { icon: Copy, title: 'Copy a theme', text: 'Start from one you like and change it.', onClick: () => setCopies(true) },
    { icon: MessageSquare, title: 'Describe it', text: 'The theme maker builds it with you.', onClick: onDescribe },
  ];

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--backdrop)' }}
      onClick={onClose}
    >
      <div
        ref={boxRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        className="kumpanya-modal flex max-h-full w-full max-w-[620px] flex-col rounded-[12px] border p-5 text-[13px] outline-none"
        style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--l2)', boxShadow: 'var(--shadow-modal)', color: 'var(--ink)' }}
      >
        <h2 id={titleId} className="text-[15px] font-semibold">
          {copies ? 'Copy a theme' : 'Create a theme'}
        </h2>
        {copies ? (
          <div className="-mx-1 mt-4 grid min-h-0 grid-cols-3 gap-3 overflow-y-auto p-1">
            {[...getOwnThemes().map(({ id }) => id), ...THEME_GROUPS.flatMap(({ ids }) => ids)].map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => onCreate(copyTheme(id))}
                className="cursor-pointer rounded-[12px] p-1.5 text-left hover:bg-[var(--hv)]"
              >
                {renderPreview(id)}
                <span className="block truncate px-1 pt-1.5">{getThemeInfo(id).label}</span>
              </button>
            ))}
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-3 gap-3">
            {ways.map(({ icon: Icon, title, text, onClick }) => (
              <button
                key={title}
                type="button"
                onClick={onClick}
                className="flex cursor-pointer flex-col items-start rounded-[12px] border border-[var(--l2)] p-4 text-left transition-colors hover:border-[var(--ac)] hover:bg-[var(--hv)]"
              >
                <Icon size={16} strokeWidth={1.7} style={{ color: 'var(--ac-fg)' }} />
                <span className="mt-2 block font-[550]">{title}</span>
                <span className="mt-1 block text-[12px]" style={{ color: 'var(--mu)' }}>
                  {text}
                </span>
              </button>
            ))}
          </div>
        )}
        {error && (
          <p role="alert" className="mt-3 text-[12px]" style={{ color: 'var(--rd)' }}>
            {error}
          </p>
        )}
        <div className="mt-5 flex shrink-0 justify-end gap-2">
          {copies && <Button onClick={() => setCopies(false)}>Back</Button>}
          <Button onClick={onClose}>Cancel</Button>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (!file) return;
            setError(null);
            createFromPicture(file).then(onCreate, (err: unknown) =>
              setError(err instanceof Error ? err.message : 'Could not open the picture'),
            );
          }}
        />
      </div>
    </div>,
    document.body,
  );
}

import React, { useRef, useState } from 'react';
import { AtSign, CircleDot, Paperclip, Plus, Slash } from 'lucide-react';
import { IconButton } from './Button';
import { ContextMenu } from './ContextMenu';
import { anchorRect } from '../lib/anchorRect';

/** Everything that can be added to a message, behind one button. */
export function ComposerAddMenu({
  onFiles,
  onInsertTrigger,
  onPickIssue,
}: {
  onFiles: (files: File[]) => void;
  onInsertTrigger: (char: '@' | '/') => void;
  /** Only where a task starts. */
  onPickIssue?: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);

  return (
    <>
      <IconButton
        ref={buttonRef}
        title="Add files, mentions or actions"
        aria-label="Add to message"
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        onClick={() => {
          const rect = buttonRef.current && anchorRect(buttonRef.current);
          if (rect) setMenu({ x: rect.left, y: rect.top - 6 });
        }}
      >
        <Plus size={16} strokeWidth={1.7} />
      </IconButton>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          above
          onClose={() => setMenu(null)}
          items={[
            {
              id: 'files',
              label: 'Files',
              icon: <Paperclip size={14} strokeWidth={1.7} />,
              onSelect: () => inputRef.current?.click(),
            },
            {
              id: 'mentions',
              label: 'Mentions',
              icon: <AtSign size={14} strokeWidth={1.7} />,
              shortcut: '@',
              onSelect: () => onInsertTrigger('@'),
            },
            {
              id: 'actions',
              label: 'Actions',
              icon: <Slash size={14} strokeWidth={1.7} />,
              shortcut: '/',
              onSelect: () => onInsertTrigger('/'),
            },
            ...(onPickIssue
              ? [
                  {
                    id: 'issue',
                    label: 'GitHub issue…',
                    icon: <CircleDot size={14} strokeWidth={1.7} />,
                    onSelect: onPickIssue,
                  },
                ]
              : []),
          ]}
        />
      )}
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

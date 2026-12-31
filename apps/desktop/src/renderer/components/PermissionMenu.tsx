import React, { useRef, useState } from 'react';
import { Shield, ShieldCheck, ShieldOff } from 'lucide-react';
import {
  PERMISSION_MODE_DESCRIPTIONS,
  PERMISSION_MODE_LABELS,
  PERMISSION_MODE_ORDER,
  type PermissionMode,
} from '@kumpanya/protocol';
import { anchorRect } from '../lib/anchorRect';
import { ContextMenu } from './ContextMenu';

const LOOKS: Record<PermissionMode, { Icon: typeof Shield; color: string }> = {
  plan: { Icon: Shield, color: 'var(--ac-fg)' },
  auto: { Icon: ShieldCheck, color: 'var(--ink)' },
  turbo: { Icon: ShieldOff, color: 'var(--am)' },
};

/** What the bot may do, next to the model in a message box. */
export function PermissionMenu({
  value,
  onChange,
}: {
  value: PermissionMode;
  onChange: (mode: PermissionMode) => void;
}) {
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [menu, setMenu] = useState<{ x: number; y: number } | null>(null);
  const { Icon, color } = LOOKS[value];
  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={menu !== null}
        aria-label={`Permission mode: ${PERMISSION_MODE_LABELS[value]}`}
        title={PERMISSION_MODE_DESCRIPTIONS[value]}
        onClick={() => {
          const rect = buttonRef.current && anchorRect(buttonRef.current);
          if (rect) setMenu({ x: rect.left, y: rect.top - 6 });
        }}
        className={`kumpanya-press inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[8px] px-2 text-[13px] font-medium whitespace-nowrap hover:bg-[var(--hv)] ${
          menu ? 'bg-[var(--hv)]' : ''
        }`}
        style={{ color }}
      >
        <Icon size={14} strokeWidth={1.7} className="shrink-0" />
        <span className="@max-[440px]:hidden">{PERMISSION_MODE_LABELS[value]}</span>
      </button>
      {menu && (
        <ContextMenu
          x={menu.x}
          y={menu.y}
          above
          onClose={() => {
            setMenu(null);
            buttonRef.current?.focus();
          }}
          items={PERMISSION_MODE_ORDER.map((mode) => {
            const { Icon: ModeIcon } = LOOKS[mode];
            return {
              id: mode,
              label: PERMISSION_MODE_LABELS[mode],
              description: PERMISSION_MODE_DESCRIPTIONS[mode],
              icon: <ModeIcon size={14} strokeWidth={1.7} />,
              checked: mode === value,
              onSelect: () => onChange(mode),
            };
          })}
        />
      )}
    </>
  );
}

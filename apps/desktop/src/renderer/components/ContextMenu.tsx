import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

export type ContextMenuItem =
  | { type: 'separator'; id: string }
  | {
      type?: 'item';
      id: string;
      label: string;
      description?: string;
      icon?: React.ReactNode;
      danger?: boolean;
      confirmLabel?: string;
      disabled?: boolean;
      onSelect: () => void | Promise<void>;
    };

export interface ContextMenuProps {
  x: number;
  y: number;
  items: readonly ContextMenuItem[];
  onClose: () => void;
}

const MENU_MARGIN = 8;

export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; ready: boolean }>({
    left: x,
    top: y,
    ready: false,
  });
  const [highlightedId, setHighlightedId] = useState<string | null>(null);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const actionableItems = useMemo(
    () =>
      items.filter(
        (item): item is Exclude<ContextMenuItem, { type: 'separator' }> =>
          item.type !== 'separator' && !item.disabled,
      ),
    [items],
  );

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let left = x;
    let top = y;
    if (left + rect.width + MENU_MARGIN > vw) {
      left = Math.max(MENU_MARGIN, x - rect.width);
    }
    if (top + rect.height + MENU_MARGIN > vh) {
      top = Math.max(MENU_MARGIN, y - rect.height);
    }
    left = Math.max(MENU_MARGIN, Math.min(left, vw - rect.width - MENU_MARGIN));
    top = Math.max(MENU_MARGIN, Math.min(top, vh - rect.height - MENU_MARGIN));
    setPos({ left, top, ready: true });
  }, [x, y, items, confirmingId]);

  const activateItem = (item: Exclude<ContextMenuItem, { type: 'separator' }>) => {
    if (item.disabled) return;
    if (item.danger && item.confirmLabel && confirmingId !== item.id) {
      setConfirmingId(item.id);
      setHighlightedId(item.id);
      return;
    }
    onClose();
    void item.onSelect();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        e.stopImmediatePropagation();
        onClose();
        return;
      }
      if (actionableItems.length === 0) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        e.stopPropagation();
        const currIdx = actionableItems.findIndex((i) => i.id === highlightedId);
        const delta = e.key === 'ArrowDown' ? 1 : -1;
        const nextIdx =
          currIdx < 0
            ? delta === 1
              ? 0
              : actionableItems.length - 1
            : (currIdx + delta + actionableItems.length) % actionableItems.length;
        setHighlightedId(actionableItems[nextIdx]?.id ?? null);
        return;
      }
      if (e.key === 'Enter' && highlightedId) {
        const target = actionableItems.find((i) => i.id === highlightedId);
        if (target) {
          e.preventDefault();
          e.stopPropagation();
          activateItem(target);
        }
      }
    };

    const onCloseOnScroll = () => onClose();
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onCloseOnScroll);
    window.addEventListener('scroll', onCloseOnScroll, true);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('resize', onCloseOnScroll);
      window.removeEventListener('scroll', onCloseOnScroll, true);
    };
  }, [actionableItems, highlightedId, confirmingId, onClose]);

  return createPortal(
    <>
      <div
        className="fixed inset-0 z-[70]"
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div
        ref={menuRef}
        role="menu"
        data-context-menu=""
        className="pergel-popover fixed z-[80] max-w-[260px] min-w-[196px] rounded-[10px] border p-1"
        style={
          {
            left: `${pos.left}px`,
            top: `${pos.top}px`,
            opacity: pos.ready ? 1 : 0,
            '--popover-origin': 'top left',
            backgroundColor: 'var(--in)',
            borderColor: 'var(--l2)',
            boxShadow: 'var(--shadow-popover)',
          } as React.CSSProperties
        }
        onContextMenu={(e) => e.preventDefault()}
      >
        {items.map((item) => {
          if (item.type === 'separator') {
            return (
              <div
                key={item.id}
                role="separator"
                className="my-1 border-t"
                style={{ borderColor: 'var(--ln)' }}
              />
            );
          }

          const isConfirming = Boolean(item.danger && item.confirmLabel && confirmingId === item.id);
          const isHighlighted = highlightedId === item.id;
          const displayLabel = isConfirming ? item.confirmLabel! : item.label;

          return (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              onMouseEnter={() => {
                if (!item.disabled) setHighlightedId(item.id);
              }}
              onClick={() => activateItem(item)}
              className={`flex w-full cursor-pointer items-center gap-2 rounded-[7px] px-2.5 py-1.5 text-left text-[13px] transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                item.danger
                  ? isConfirming
                    ? 'bg-[var(--ra)] font-medium'
                    : isHighlighted
                      ? 'bg-[var(--ra)]'
                      : 'hover:bg-[var(--ra)]'
                  : isHighlighted
                    ? 'bg-[var(--hv)]'
                    : 'hover:bg-[var(--hv)]'
              }`}
              style={{
                color: item.danger ? 'var(--rd)' : 'var(--ink)',
              }}
            >
              {item.icon && (
                <span
                  className="grid shrink-0 place-items-center"
                  style={{ color: item.danger ? 'var(--rd)' : 'var(--mu)' }}
                >
                  {item.icon}
                </span>
              )}
              <span className="min-w-0 flex-1">
                <span className="block truncate">{displayLabel}</span>
                {item.description && !isConfirming && (
                  <span
                    className="block truncate text-[11px]"
                    style={{ color: item.danger ? 'var(--rd)' : 'var(--fa)', opacity: 0.85 }}
                  >
                    {item.description}
                  </span>
                )}
              </span>
            </button>
          );
        })}
      </div>
    </>,
    document.body,
  );
}

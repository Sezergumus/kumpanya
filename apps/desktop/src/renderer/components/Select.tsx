import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { anchorRect } from '../lib/anchorRect';

export interface SelectOption<T extends string> {
  value: T;
  label: string;
  description?: string;
  badge?: string;
  icon?: React.ReactNode;
  disabled?: boolean;
}

export interface SelectProps<T extends string> {
  id?: string;
  ariaLabel?: string;
  title?: string;
  value: T;
  options: readonly SelectOption<T>[];
  onChange: (value: T) => void;
  placeholder?: string;
  size?: 'sm' | 'md';
  fullWidth?: boolean;
  disabled?: boolean;
  placement?: 'up' | 'down';
  minMenuWidth?: number;
  className?: string;
}

interface MenuPosition {
  left: number;
  width: number;
  maxHeight: number;
  top?: number;
  bottom?: number;
  actualPlacement: 'up' | 'down';
}

const POPOVER_MARGIN = 10;
const POPOVER_GAP = 6;
const MAX_MENU_HEIGHT = 320;

export function Select<T extends string>({
  id,
  ariaLabel,
  title,
  value,
  options,
  onChange,
  placeholder = 'Select…',
  size = 'md',
  fullWidth = false,
  disabled = false,
  placement = 'down',
  minMenuWidth,
  className = '',
}: SelectProps<T>) {
  const [open, setOpen] = useState(false);
  const [highlightedIndex, setHighlightedIndex] = useState(-1);
  const [pos, setPos] = useState<MenuPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const selectedOption = useMemo(
    () => options.find((opt) => opt.value === value),
    [options, value],
  );

  const findNextEnabledIndex = (start: number, delta: 1 | -1): number => {
    if (options.length === 0) return -1;
    let idx = start;
    for (let i = 0; i < options.length; i++) {
      idx = (idx + delta + options.length) % options.length;
      if (!options[idx]?.disabled) return idx;
    }
    return -1;
  };

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const selectedIdx = options.findIndex((o) => o.value === value && !o.disabled);
    setHighlightedIndex(selectedIdx >= 0 ? selectedIdx : findNextEnabledIndex(-1, 1));

    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.stopImmediatePropagation();
        e.preventDefault();
        setOpen(false);
        triggerRef.current?.focus();
      } else if (e.key === 'ArrowDown') {
        e.stopPropagation();
        e.preventDefault();
        setHighlightedIndex((prev) => findNextEnabledIndex(prev < 0 ? -1 : prev, 1));
      } else if (e.key === 'ArrowUp') {
        e.stopPropagation();
        e.preventDefault();
        setHighlightedIndex((prev) => findNextEnabledIndex(prev < 0 ? 0 : prev, -1));
      } else if (e.key === 'Enter' || e.key === ' ') {
        const target = e.target as HTMLElement | null;
        if (target && target.closest('input, textarea')) return;
        if (highlightedIndex >= 0 && options[highlightedIndex] && !options[highlightedIndex].disabled) {
          e.stopPropagation();
          e.preventDefault();
          onChange(options[highlightedIndex].value);
          setOpen(false);
          triggerRef.current?.focus();
        }
      }
    };

    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, options, value, highlightedIndex, onChange]);

  useLayoutEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const el = triggerRef.current;
      if (!el) return;
      const rect = anchorRect(el);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const desiredWidth = Math.max(rect.width, minMenuWidth ?? 180);
      const width = Math.min(desiredWidth, vw - POPOVER_MARGIN * 2);
      const left = Math.max(
        POPOVER_MARGIN,
        Math.min(rect.left, vw - width - POPOVER_MARGIN),
      );
      const spaceAbove = rect.top - POPOVER_MARGIN - POPOVER_GAP;
      const spaceBelow = vh - rect.bottom - POPOVER_MARGIN - POPOVER_GAP;

      const actualPlacement: 'up' | 'down' =
        placement === 'up'
          ? spaceAbove >= 160 || spaceAbove >= spaceBelow
            ? 'up'
            : 'down'
          : spaceBelow >= 160 || spaceBelow >= spaceAbove
            ? 'down'
            : 'up';

      if (actualPlacement === 'down') {
        const maxHeight = Math.max(110, Math.min(MAX_MENU_HEIGHT, spaceBelow));
        setPos({
          left,
          width,
          top: rect.bottom + POPOVER_GAP,
          maxHeight,
          actualPlacement,
        });
      } else {
        const maxHeight = Math.max(110, Math.min(MAX_MENU_HEIGHT, spaceAbove));
        setPos({
          left,
          width,
          bottom: vh - rect.top + POPOVER_GAP,
          maxHeight,
          actualPlacement,
        });
      }
    };

    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, placement, minMenuWidth]);

  useEffect(() => {
    if (!open || highlightedIndex < 0) return;
    const item = menuRef.current?.querySelector<HTMLElement>(`[data-option-index="${highlightedIndex}"]`);
    // Only the arrow keys may scroll the list, never the pointer resting on a cut-off row.
    if (item && !item.matches(':hover')) item.scrollIntoView({ block: 'nearest' });
  }, [open, highlightedIndex]);

  const sizeClass =
    size === 'sm' ? 'h-7 px-2 text-[12px]' : 'h-8 px-2.5 text-[13px]';

  return (
    <div className={`relative ${fullWidth ? 'w-full' : 'inline-block'} ${className}`}>
      <button
        ref={triggerRef}
        id={id}
        type="button"
        role="combobox"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={title}
        disabled={disabled}
        onClick={() => {
          if (!disabled) setOpen((v) => !v);
        }}
        className={`kumpanya-press inline-flex items-center justify-between gap-2 rounded-[8px] border bg-[var(--in)] transition-colors hover:bg-[color-mix(in_srgb,var(--in),var(--ink)_5%)] focus-visible:outline-2 focus-visible:outline-[var(--ac)] focus-visible:outline-offset-2 disabled:cursor-not-allowed disabled:opacity-45 ${sizeClass} ${
          fullWidth ? 'w-full' : ''
        }`}
        style={{
          borderColor: open ? 'var(--ac)' : 'var(--l2)',
          color: selectedOption ? 'var(--ink)' : 'var(--fa)',
        }}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          {selectedOption?.icon && (
            <span className="grid shrink-0 place-items-center">{selectedOption.icon}</span>
          )}
          <span className="truncate font-normal">
            {selectedOption ? selectedOption.label : placeholder}
          </span>
        </span>
        <ChevronDown
          size={size === 'sm' ? 12 : 14}
          strokeWidth={1.7}
          className={`shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
          style={{ color: 'var(--mu)' }}
        />
      </button>

      {open &&
        pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} />
            <div
              ref={menuRef}
              role="listbox"
              aria-label={ariaLabel}
              className={`${
                pos.actualPlacement === 'up' ? 'kumpanya-popover-up' : 'kumpanya-popover'
              } fixed z-[80] overflow-y-auto rounded-[12px] border p-1`}
              style={
                {
                  left: `${pos.left}px`,
                  width: `${pos.width}px`,
                  maxHeight: `${pos.maxHeight}px`,
                  top: pos.actualPlacement === 'down' ? `${pos.top}px` : undefined,
                  bottom: pos.actualPlacement === 'up' ? `${pos.bottom}px` : undefined,
                  backgroundColor: 'var(--in)',
                  borderColor: 'var(--l2)',
                  boxShadow: 'var(--shadow-popover)',
                } as React.CSSProperties
              }
            >
              {options.map((option, idx) => {
                const selected = option.value === value;
                const highlighted = idx === highlightedIndex;
                return (
                  <button
                    key={option.value}
                    type="button"
                    role="option"
                    data-option-index={idx}
                    aria-selected={selected}
                    disabled={option.disabled}
                    onMouseEnter={() => {
                      if (!option.disabled) setHighlightedIndex(idx);
                    }}
                    onClick={() => {
                      if (option.disabled) return;
                      onChange(option.value);
                      setOpen(false);
                      triggerRef.current?.focus();
                    }}
                    className={`flex w-full items-center justify-between gap-2 rounded-[8px] px-2.5 py-1.5 text-left transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
                      highlighted ? 'bg-[var(--hv)]' : 'hover:bg-[var(--hv)]'
                    }`}
                    style={{
                      color: selected ? 'var(--ac-fg)' : 'var(--ink)',
                    }}
                  >
                    <div className="flex min-w-0 flex-1 items-start gap-2">
                      {option.icon && (
                        <span className="mt-0.5 grid shrink-0 place-items-center">
                          {option.icon}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13px] font-medium leading-[1.3]">
                          {option.label}
                        </div>
                        {option.description && (
                          <div
                            className="mt-0.5 text-[12px] leading-[1.35]"
                            style={{ color: 'var(--mu)' }}
                          >
                            {option.description}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {option.badge && (
                        <span
                          className="text-[11px]"
                          style={{ color: 'var(--fa)' }}
                        >
                          {option.badge}
                        </span>
                      )}
                      {selected && (
                        <Check
                          size={14}
                          strokeWidth={2}
                          className="shrink-0"
                          style={{ color: 'var(--ac-fg)' }}
                        />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}

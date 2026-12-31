import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, SlidersHorizontal } from 'lucide-react';
import {
  EFFORT_LABELS,
  findModelPreset,
  PROVIDER_DEFAULT_EFFORTS,
  splitModelLevel,
  type DetectedCli,
  type EffortLevel,
  type ProviderId,
} from '@kumpanya/protocol';
import { anchorRect } from '../lib/anchorRect';

export interface SupportedEffortsInfo {
  levels: readonly EffortLevel[];
  defaultEffort?: EffortLevel;
  requiresModel?: boolean;
}

export function getSupportedEfforts(
  provider: ProviderId,
  model: string | undefined,
  clis: DetectedCli[],
): SupportedEffortsInfo {
  const cli = clis.find((c) => c.id === provider);
  const preset = model ? findModelPreset(provider, cli?.models, model) : undefined;
  if (preset && preset.effortLevels !== undefined) {
    return {
      levels: preset.effortLevels,
      // An ID that names another level than the usual one runs with that.
      defaultEffort: splitModelLevel(provider, model!).level ?? preset.defaultEffort,
    };
  }
  return {
    levels: PROVIDER_DEFAULT_EFFORTS[provider],
    requiresModel: provider === 'opencode' && !model,
  };
}

interface EffortSelectorProps {
  provider: ProviderId;
  model?: string;
  clis: DetectedCli[];
  value?: EffortLevel;
  onChange: (effort: EffortLevel | null) => void;
  placement?: 'up' | 'down';
  compact?: boolean;
  fullWidth?: boolean;
}

interface PopoverPosition {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  actualPlacement: 'up' | 'down';
}

const POPOVER_MARGIN = 12;
const POPOVER_GAP = 6;
const POPOVER_EST_HEIGHT = 240;

export function EffortSelector({
  provider,
  model,
  clis,
  value,
  onChange,
  placement = 'up',
  compact = true,
  fullWidth = false,
}: EffortSelectorProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<PopoverPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const info = useMemo(
    () => getSupportedEfforts(provider, model, clis),
    [provider, model, clis],
  );

  useEffect(() => {
    if (!open) {
      setPos(null);
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.stopImmediatePropagation();
        e.preventDefault();
        setOpen(false);
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const updatePosition = () => {
      const el = triggerRef.current;
      if (!el) return;
      const rect = anchorRect(el);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = 176;
      const left = Math.max(
        POPOVER_MARGIN,
        Math.min(rect.left, vw - width - POPOVER_MARGIN),
      );
      const spaceAbove = rect.top - POPOVER_MARGIN - POPOVER_GAP;
      const spaceBelow = vh - rect.bottom - POPOVER_MARGIN - POPOVER_GAP;
      const actualPlacement: 'up' | 'down' =
        placement === 'up'
          ? spaceAbove >= POPOVER_EST_HEIGHT || spaceAbove >= spaceBelow
            ? 'up'
            : 'down'
          : spaceBelow >= POPOVER_EST_HEIGHT || spaceBelow >= spaceAbove
            ? 'down'
            : 'up';

      if (actualPlacement === 'down') {
        const top = Math.max(
          POPOVER_MARGIN,
          Math.min(rect.bottom + POPOVER_GAP, vh - POPOVER_EST_HEIGHT - POPOVER_MARGIN),
        );
        setPos({ left, width, top, actualPlacement });
      } else {
        const bottom = Math.max(
          POPOVER_MARGIN,
          Math.min(vh - rect.top + POPOVER_GAP, vh - POPOVER_EST_HEIGHT - POPOVER_MARGIN),
        );
        setPos({ left, width, bottom, actualPlacement });
      }
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open, placement]);

  if (info.levels.length === 0) {
    return null;
  }

  const disabled = Boolean(info.requiresModel);
  const defaultLabel = info.defaultEffort
    ? `Default (${EFFORT_LABELS[info.defaultEffort]})`
    : 'Default';

  return (
    <div className={`relative ${fullWidth ? 'w-full' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        disabled={disabled}
        onClick={() => setOpen((v) => !v)}
        title={
          disabled
            ? 'Select a model first to set OpenCode variant'
            : 'Select reasoning effort level'
        }
        className={`kumpanya-press inline-flex items-center gap-1 rounded-[8px] transition-colors disabled:cursor-not-allowed disabled:opacity-45 ${
          compact ? 'h-7 px-2 text-[12px] hover:bg-[var(--hv)]' : 'h-8 border bg-[var(--in)] px-2.5 text-[13px] hover:bg-[color-mix(in_srgb,var(--in),var(--ink)_5%)]'
        } ${fullWidth ? 'w-full justify-between' : ''}`}
        style={{
          color: value ? 'var(--text-primary)' : 'var(--text-muted)',
          borderColor: compact ? 'transparent' : 'var(--l2)',
        }}
      >
        <span className="inline-flex items-center gap-1.5">
          <SlidersHorizontal size={12} strokeWidth={1.7} />
          {compact && (
            <>
              <span className="font-medium @max-[600px]:hidden" style={{ color: 'var(--ink)' }}>
                Effort
              </span>
              <span className="@max-[600px]:hidden">·</span>
            </>
          )}
          <span className={compact ? '@max-[520px]:hidden' : 'font-medium'}>
            {value ? EFFORT_LABELS[value] : 'Default'}
          </span>
        </span>
        <ChevronDown size={12} strokeWidth={1.7} style={{ color: 'var(--text-muted)' }} />
      </button>

      {open &&
        pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} />
            <div
              className={`${
                pos.actualPlacement === 'up' ? 'kumpanya-popover-up' : 'kumpanya-popover'
              } fixed z-[80] overflow-hidden rounded-[8px] border p-1`}
              style={
                {
                  left: `${pos.left}px`,
                  width: `${pos.width}px`,
                  top: pos.actualPlacement === 'down' ? `${pos.top}px` : undefined,
                  bottom: pos.actualPlacement === 'up' ? `${pos.bottom}px` : undefined,
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border)',
                  boxShadow: 'var(--shadow-popover)',
                } as React.CSSProperties
              }
            >
              <button
                type="button"
                onClick={() => {
                  onChange(null);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-[12px] hover:bg-[var(--bg-hover)]"
                style={{ color: !value ? 'var(--accent)' : 'var(--text-primary)' }}
              >
                <span>{defaultLabel}</span>
                {!value && <Check size={12} strokeWidth={2} />}
              </button>

              <div
                className="my-1 border-t pt-1 space-y-0.5"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                {info.levels.map((level) => {
                  const selected = value === level;
                  return (
                    <button
                      key={level}
                      type="button"
                      onClick={() => {
                        onChange(level);
                        setOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-[12px] hover:bg-[var(--bg-hover)]"
                      style={{ color: selected ? 'var(--accent)' : 'var(--text-primary)' }}
                    >
                      <span className={selected ? 'font-medium' : ''}>
                        {EFFORT_LABELS[level]}
                      </span>
                      {selected && <Check size={12} strokeWidth={2} />}
                    </button>
                  );
                })}
              </div>
            </div>
          </>,
          document.body,
        )}
    </div>
  );
}

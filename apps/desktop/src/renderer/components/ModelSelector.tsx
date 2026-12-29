import React, { useEffect, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';
import { PROVIDER_MODEL_PRESETS, type ProviderId } from '@stave/protocol';

interface ModelSelectorProps {
  provider: ProviderId;
  value?: string;
  onChange: (model: string | null) => void;
  placement?: 'up' | 'down';
  compact?: boolean;
}

export function ModelSelector({
  provider,
  value,
  onChange,
  placement = 'up',
  compact = true,
}: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const [customDraft, setCustomDraft] = useState('');

  const presets = PROVIDER_MODEL_PRESETS[provider] ?? [];
  const activePreset = value ? presets.find((p) => p.id === value) : undefined;
  const displayLabel = activePreset ? activePreset.label : value || 'Default model';

  useEffect(() => {
    if (!open) return;
    setCustomDraft(value ?? '');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, value]);

  const applyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = customDraft.trim();
    onChange(trimmed || null);
    setOpen(false);
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Select model (or leave on CLI default)"
        className={`stave-press inline-flex items-center gap-1 rounded-[6px] px-2 hover:bg-[var(--bg-hover)] ${
          compact ? 'h-7 text-[12px]' : 'h-8 border text-[12.5px]'
        }`}
        style={{
          color: value ? 'var(--text-primary)' : 'var(--text-muted)',
          borderColor: compact ? 'transparent' : 'var(--border)',
          backgroundColor: compact ? 'transparent' : 'var(--bg-surface)',
        }}
      >
        <span className="no-ligatures max-w-[140px] truncate font-mono text-[11.5px]">
          {displayLabel}
        </span>
        <ChevronDown size={11} strokeWidth={1.6} style={{ color: 'var(--text-muted)' }} />
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-30" onClick={() => setOpen(false)} />
          <div
            className={`${
              placement === 'up'
                ? 'stave-popover-up bottom-full mb-1.5'
                : 'stave-popover top-full mt-1.5'
            } absolute left-0 z-40 w-60 rounded-[9px] border p-1.5`}
            style={
              {
                '--popover-origin': placement === 'up' ? 'bottom left' : 'top left',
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
              <span>Default (CLI)</span>
              {!value && <Check size={12.5} strokeWidth={2} />}
            </button>

            {presets.length > 0 && (
              <div
                className="my-1 border-t pt-1 space-y-0.5"
                style={{ borderColor: 'var(--border-subtle)' }}
              >
                {presets.map((preset) => {
                  const selected = value === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        onChange(preset.id);
                        setOpen(false);
                      }}
                      className="flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                    >
                      <div className="min-w-0">
                        <div
                          className="text-[12px] font-medium"
                          style={{ color: selected ? 'var(--accent)' : 'var(--text-primary)' }}
                        >
                          {preset.label}
                        </div>
                        <div
                          className="no-ligatures truncate font-mono text-[10.5px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {preset.id}
                        </div>
                      </div>
                      {selected && (
                        <Check size={12.5} strokeWidth={2} style={{ color: 'var(--accent)' }} />
                      )}
                    </button>
                  );
                })}
              </div>
            )}

            <form
              onSubmit={applyCustom}
              className="mt-1 flex items-center gap-1 border-t px-1 pt-1.5"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <input
                type="text"
                value={customDraft}
                onChange={(e) => setCustomDraft(e.target.value)}
                placeholder="Custom model ID…"
                className="no-ligatures h-7 min-w-0 flex-1 rounded-[5px] border px-2 font-mono text-[11px] outline-none focus:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              />
              <button
                type="submit"
                className="stave-press h-7 rounded-[5px] px-2 text-[11.5px] font-medium text-white"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                Set
              </button>
            </form>
          </div>
        </>
      )}
    </div>
  );
}

import React, { useEffect, useMemo, useState } from 'react';
import { Check, ChevronDown, RefreshCw, Search } from 'lucide-react';
import type { DetectedCli, ModelPreset, ProviderId } from '@stave/protocol';

interface ModelSelectorProps {
  provider: ProviderId;
  clis: DetectedCli[];
  value?: string;
  onChange: (model: string | null) => void;
  onRefreshModels?: () => void;
  placement?: 'up' | 'down';
  compact?: boolean;
}

interface ModelGroupSection {
  name: string | null;
  items: ModelPreset[];
}

function groupModels(models: ModelPreset[]): ModelGroupSection[] {
  const sections: ModelGroupSection[] = [];
  const byName = new Map<string | null, ModelPreset[]>();

  for (const model of models) {
    const key = model.group ?? null;
    let list = byName.get(key);
    if (!list) {
      list = [];
      byName.set(key, list);
      sections.push({ name: key, items: list });
    }
    list.push(model);
  }

  return sections;
}

export function ModelSelector({
  provider,
  clis,
  value,
  onChange,
  onRefreshModels,
  placement = 'up',
  compact = true,
}: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('');
  const [customDraft, setCustomDraft] = useState('');

  const cli = useMemo(() => clis.find((c) => c.id === provider), [clis, provider]);
  const models = cli?.models ?? [];
  const loading = Boolean(cli?.modelsLoading);

  const activePreset = value ? models.find((m) => m.id === value) : undefined;
  const displayLabel = activePreset ? activePreset.label : value || 'Default model';

  const showSearch = models.length > 6;
  const filteredModels = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return models;
    return models.filter(
      (m) =>
        m.id.toLowerCase().includes(q) ||
        m.label.toLowerCase().includes(q) ||
        (m.group?.toLowerCase().includes(q) ?? false),
    );
  }, [models, filter]);

  const sections = useMemo(() => groupModels(filteredModels), [filteredModels]);
  const hasNamedGroups = sections.some((s) => s.name !== null);

  useEffect(() => {
    if (!open) {
      setFilter('');
      return;
    }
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
        <span className="no-ligatures max-w-[160px] truncate font-mono text-[11.5px]">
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
            } absolute left-0 z-40 w-72 rounded-[9px] border p-1.5`}
            style={
              {
                '--popover-origin': placement === 'up' ? 'bottom left' : 'top left',
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border)',
                boxShadow: 'var(--shadow-popover)',
              } as React.CSSProperties
            }
          >
            {showSearch && (
              <div
                className="mb-1 flex items-center gap-1.5 rounded-[6px] border px-2"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border)',
                }}
              >
                <Search size={12} strokeWidth={1.6} style={{ color: 'var(--text-muted)' }} />
                <input
                  type="text"
                  autoFocus
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Filter models…"
                  className="h-7 min-w-0 flex-1 bg-transparent text-[12px] outline-none"
                  style={{ color: 'var(--text-primary)' }}
                />
              </div>
            )}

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

            <div
              className="my-1 max-h-[260px] overflow-y-auto border-t pt-1"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              {loading && models.length === 0 ? (
                <div
                  className="flex items-center gap-2 px-2.5 py-2 text-[12px]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <RefreshCw size={12} strokeWidth={1.6} className="animate-spin" />
                  <span>Loading models from CLI…</span>
                </div>
              ) : filteredModels.length === 0 ? (
                <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                  <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                    {filter.trim() ? 'No matching models' : 'No models detected'}
                  </span>
                  {!filter.trim() && onRefreshModels && (
                    <button
                      type="button"
                      onClick={onRefreshModels}
                      className="stave-press inline-flex items-center gap-1 rounded-[5px] border px-2 py-0.5 text-[11px] hover:bg-[var(--bg-hover)]"
                      style={{
                        borderColor: 'var(--border)',
                        color: 'var(--text-secondary)',
                      }}
                    >
                      <RefreshCw size={10.5} strokeWidth={1.6} />
                      <span>Rescan</span>
                    </button>
                  )}
                </div>
              ) : (
                <div className="space-y-1">
                  {sections.map((section, sectionIdx) => (
                    <div key={section.name ?? `group-${sectionIdx}`} className="space-y-0.5">
                      {hasNamedGroups && section.name && (
                        <div
                          className="px-2.5 pt-1 text-[10.5px] font-medium uppercase tracking-[0.05em]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          {section.name}
                        </div>
                      )}
                      {section.items.map((preset) => {
                        const selected = value === preset.id;
                        const showId = preset.label !== preset.id;
                        return (
                          <button
                            key={preset.id}
                            type="button"
                            onClick={() => {
                              onChange(preset.id);
                              setOpen(false);
                            }}
                            title={preset.description}
                            className="flex w-full items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                          >
                            <div className="min-w-0">
                              <div
                                className="truncate text-[12px] font-medium"
                                style={{
                                  color: selected ? 'var(--accent)' : 'var(--text-primary)',
                                }}
                              >
                                {preset.label}
                              </div>
                              {showId && (
                                <div
                                  className="no-ligatures truncate font-mono text-[10.5px]"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {preset.id}
                                </div>
                              )}
                            </div>
                            {selected && (
                              <Check
                                size={12.5}
                                strokeWidth={2}
                                className="shrink-0"
                                style={{ color: 'var(--accent)' }}
                              />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              )}
            </div>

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

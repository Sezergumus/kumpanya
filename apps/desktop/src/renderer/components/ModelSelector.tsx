import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, ChevronRight, RefreshCw, Search } from 'lucide-react';
import {
  findModelPreset,
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  PROVIDER_SHORT_LABELS,
  type DetectedCli,
  type ModelPreset,
  type ProviderId,
} from '@kumpanya/protocol';
import { ProviderIcon } from './ProviderIcon';
import { anchorRect } from '../lib/anchorRect';

interface ModelSelectorProps {
  provider: ProviderId;
  value?: string;
  clis: DetectedCli[];
  onChange: (provider: ProviderId, model: string | null) => void;
  onRefreshModels?: () => void;
  placement?: 'up' | 'down';
  compact?: boolean;
  fullWidth?: boolean;
  requireInstalled?: boolean;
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

interface PopoverPosition {
  left: number;
  width: number;
  top?: number;
  bottom?: number;
  actualPlacement: 'up' | 'down';
}

const POPOVER_MARGIN = 12;
/** Left out when the message box is narrow, so that the name of the CLI stays readable. */
const NARROW = '@max-[520px]:hidden';
const VERY_NARROW = '@max-[400px]:hidden';
const POPOVER_GAP = 6;
const POPOVER_EST_HEIGHT = 368;

export function ModelSelector({
  provider,
  value,
  clis,
  onChange,
  onRefreshModels,
  placement = 'up',
  compact = true,
  fullWidth = false,
  requireInstalled = false,
}: ModelSelectorProps) {
  const [open, setOpen] = useState(false);
  const [previewProvider, setPreviewProvider] = useState<ProviderId>(provider);
  const [filter, setFilter] = useState('');
  const [customDraft, setCustomDraft] = useState('');
  const [pos, setPos] = useState<PopoverPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const activeCli = useMemo(() => clis.find((c) => c.id === provider), [clis, provider]);
  const activeModels = activeCli?.models ?? [];
  const activePreset = value ? findModelPreset(provider, activeModels, value) : undefined;
  const activeModelLabel = activePreset ? activePreset.label : value;

  const previewCli = useMemo(
    () => clis.find((c) => c.id === previewProvider),
    [clis, previewProvider],
  );
  const previewInstalled = Boolean(previewCli?.installed);
  const previewModels = previewCli?.models ?? [];
  const previewLoading = Boolean(previewCli?.modelsLoading);
  const previewDisabled = requireInstalled && !previewInstalled;

  const sections = useMemo(() => groupModels(previewModels), [previewModels]);
  const hasNamedGroups = sections.some((s) => s.name !== null);

  const query = filter.trim().toLowerCase();
  const isSearching = query.length > 0;

  const searchResults = useMemo(() => {
    if (!isSearching) return [];
    const results: Array<{
      id: ProviderId;
      installed: boolean;
      includeDefault: boolean;
      models: ModelPreset[];
    }> = [];

    for (const id of PROVIDER_ORDER) {
      const cli = clis.find((c) => c.id === id);
      const installed = Boolean(cli?.installed);
      const labelMatch =
        PROVIDER_LABELS[id].toLowerCase().includes(query) ||
        PROVIDER_SHORT_LABELS[id].toLowerCase().includes(query) ||
        id.toLowerCase().includes(query);
      const matchedModels = (cli?.models ?? []).filter(
        (m) =>
          m.id.toLowerCase().includes(query) ||
          m.label.toLowerCase().includes(query) ||
          (m.group?.toLowerCase().includes(query) ?? false),
      );
      if (labelMatch || matchedModels.length > 0) {
        results.push({
          id,
          installed,
          includeDefault: labelMatch,
          models: matchedModels,
        });
      }
    }

    return results;
  }, [clis, isSearching, query]);

  useEffect(() => {
    if (!open) {
      setFilter('');
      setPos(null);
      return;
    }
    setPreviewProvider(provider);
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
  }, [open, provider]);

  useLayoutEffect(() => {
    if (!open) return;

    const updatePosition = () => {
      const el = triggerRef.current;
      if (!el) return;
      const rect = anchorRect(el);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(468, vw - POPOVER_MARGIN * 2);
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

  useEffect(() => {
    if (!open) return;
    setCustomDraft(previewProvider === provider ? (value ?? '') : '');
  }, [open, previewProvider, provider, value]);

  const handleSelect = (nextProvider: ProviderId, nextModel: string | null) => {
    const cli = clis.find((c) => c.id === nextProvider);
    if (requireInstalled && !cli?.installed) return;
    onChange(nextProvider, nextModel);
    setOpen(false);
  };

  const applyCustom = (e: React.FormEvent) => {
    e.preventDefault();
    if (previewDisabled) return;
    const trimmed = customDraft.trim();
    onChange(previewProvider, trimmed || null);
    setOpen(false);
  };

  return (
    <div className={`relative flex min-w-0 ${fullWidth ? 'w-full' : ''}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        title="Select CLI provider and model"
        className={`kumpanya-press inline-flex items-center gap-1.5 rounded-[8px] px-2.5 transition-colors ${
          compact ? 'h-7 min-w-0 max-w-[200px] text-[12px] hover:bg-[var(--hv)]' : 'h-8 border bg-[var(--in)] text-[13px] hover:bg-[color-mix(in_srgb,var(--in),var(--ink)_5%)]'
        } ${fullWidth ? 'w-full justify-between' : ''}`}
        style={{
          color: 'var(--text-primary)',
          borderColor: compact ? 'transparent' : 'var(--l2)',
        }}
      >
        <span className="flex min-w-0 items-center gap-1.5">
          <ProviderIcon provider={provider} size={14} decorative />
          {activeModelLabel ? (
            <>
              <span className={`shrink-0 font-medium ${compact ? NARROW : ''}`}>{PROVIDER_SHORT_LABELS[provider]}</span>
              <span className={compact ? NARROW : ''} style={{ color: 'var(--text-muted)' }}>·</span>
              <span className="no-ligatures min-w-0 max-w-[120px] truncate font-mono text-[12px]">
                {activeModelLabel}
              </span>
            </>
          ) : (
            <>
              <span className={`truncate font-medium ${compact ? VERY_NARROW : ''}`}>{PROVIDER_LABELS[provider]}</span>
              <span className={compact ? NARROW : ''} style={{ color: 'var(--text-muted)' }}>·</span>
              <span className={`truncate ${compact ? NARROW : ''}`} style={{ color: 'var(--text-muted)' }}>
                Default
              </span>
            </>
          )}
        </span>
        <ChevronDown
          size={12}
          strokeWidth={1.7}
          className="shrink-0"
          style={{ color: 'var(--text-muted)' }}
        />
      </button>

      {open &&
        pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[70]" onClick={() => setOpen(false)} />
            <div
              className={`${
                pos.actualPlacement === 'up' ? 'kumpanya-popover-up' : 'kumpanya-popover'
              } fixed z-[80] overflow-hidden rounded-[12px] border`}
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
            {/* Top search bar */}
            <div
              className="flex items-center gap-2 border-b px-2.5 py-2"
              style={{ borderColor: 'var(--border-subtle)' }}
            >
              <Search size={14} strokeWidth={1.7} style={{ color: 'var(--text-muted)' }} />
              <input
                type="text"
                autoFocus
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Search CLIs & models…"
                className="h-6 min-w-0 flex-1 bg-transparent text-[12px] outline-none placeholder:text-[var(--text-muted)]"
                style={{ color: 'var(--text-primary)' }}
              />
              {onRefreshModels && (
                <button
                  type="button"
                  onClick={onRefreshModels}
                  title="Rescan installed CLIs and models"
                  aria-label="Rescan installed CLIs and models"
                  className="kumpanya-press inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[6px] hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-muted)' }}
                >
                  <RefreshCw size={12} strokeWidth={1.7} />
                </button>
              )}
            </div>

            {isSearching ? (
              <div className="h-[320px] overflow-y-auto p-1.5 [scrollbar-gutter:stable]">
                {searchResults.length === 0 ? (
                  <div
                    className="flex h-full items-center justify-center text-[12px]"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    No matching CLIs or models
                  </div>
                ) : (
                  <div className="space-y-2">
                    {searchResults.map((group) => {
                      const disabled = requireInstalled && !group.installed;
                      return (
                        <div key={group.id} className="space-y-0.5">
                          <div
                            className="flex items-center justify-between px-2.5 pt-1 text-[12px] font-medium"
                            style={{ color: 'var(--text-muted)' }}
                          >
                            <span>{PROVIDER_LABELS[group.id]}</span>
                            {!group.installed && <span>Missing</span>}
                          </div>

                          {group.includeDefault && (
                            <button
                              type="button"
                              disabled={disabled}
                              onClick={() => handleSelect(group.id, null)}
                              className="flex w-full items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                            >
                              <span
                                className="text-[12px] font-medium"
                                style={{
                                  color:
                                    provider === group.id && !value
                                      ? 'var(--accent)'
                                      : 'var(--text-primary)',
                                }}
                              >
                                Default ({PROVIDER_SHORT_LABELS[group.id]})
                              </span>
                              {provider === group.id && !value && (
                                <Check
                                  size={12}
                                  strokeWidth={2}
                                  className="shrink-0"
                                  style={{ color: 'var(--accent)' }}
                                />
                              )}
                            </button>
                          )}

                          {group.models.map((preset) => {
                            const selected = provider === group.id && preset === activePreset;
                            const showId = preset.label !== preset.id;
                            return (
                              <button
                                key={`${group.id}:${preset.id}`}
                                type="button"
                                disabled={disabled}
                                onClick={() => handleSelect(group.id, preset.id)}
                                title={preset.description}
                                className="flex w-full items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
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
                                      className="no-ligatures truncate font-mono text-[11px]"
                                      style={{ color: 'var(--text-muted)' }}
                                    >
                                      {preset.id}
                                    </div>
                                  )}
                                </div>
                                {selected && (
                                  <Check
                                    size={12}
                                    strokeWidth={2}
                                    className="shrink-0"
                                    style={{ color: 'var(--accent)' }}
                                  />
                                )}
                              </button>
                            );
                          })}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex h-[320px]">
                {/* Left rail: CLIs */}
                <div
                  className="w-[184px] shrink-0 overflow-y-auto border-r p-1.5"
                  style={{ borderColor: 'var(--border-subtle)' }}
                >
                  <div className="space-y-0.5">
                    {PROVIDER_ORDER.map((id) => {
                      const info = clis.find((c) => c.id === id);
                      const installed = Boolean(info?.installed);
                      const isActive = provider === id;
                      const isPreview = previewProvider === id;
                      const countText = !installed
                        ? 'Missing'
                        : info?.modelsLoading
                          ? '…'
                          : String(info?.models.length ?? 0);

                      return (
                        <button
                          key={id}
                          type="button"
                          onMouseEnter={() => setPreviewProvider(id)}
                          onClick={() => setPreviewProvider(id)}
                          className={`flex w-full items-center justify-between gap-1.5 rounded-[6px] px-2 py-2 text-left transition-colors ${
                            isPreview ? 'bg-[var(--sl)]' : 'hover:bg-[var(--hv)]'
                          }`}
                          style={{
                            color: isPreview
                              ? 'var(--text-primary)'
                              : installed
                                ? 'var(--text-secondary)'
                                : 'var(--text-muted)',
                          }}
                        >
                          <div className="flex min-w-0 items-center gap-1.5">
                            <ProviderIcon provider={id} size={14} decorative />
                            <span
                              className={`truncate text-[12px] ${
                                isActive ? 'font-medium' : ''
                              }`}
                            >
                              {PROVIDER_LABELS[id]}
                            </span>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <span
                              className="tabular-nums text-[11px]"
                              style={{ color: 'var(--text-muted)' }}
                            >
                              {countText}
                            </span>
                            <ChevronRight
                              size={12}
                              strokeWidth={1.7}
                              className={isPreview ? '' : 'invisible'}
                              style={{ color: 'var(--text-muted)' }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Right pane: models for previewProvider */}
                <div className="flex min-w-0 flex-1 flex-col">
                  <div className="flex-1 overflow-y-auto p-1.5 [scrollbar-gutter:stable]">
                    <button
                      type="button"
                      disabled={previewDisabled}
                      onClick={() => handleSelect(previewProvider, null)}
                      className="flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-[12px] hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                      style={{
                        color:
                          provider === previewProvider && !value
                            ? 'var(--accent)'
                            : 'var(--text-primary)',
                      }}
                    >
                      <span className="font-medium">
                        Default ({PROVIDER_SHORT_LABELS[previewProvider]})
                      </span>
                      {provider === previewProvider && !value && (
                        <Check size={12} strokeWidth={2} />
                      )}
                    </button>

                    <div
                      className="my-1 border-t pt-1"
                      style={{ borderColor: 'var(--border-subtle)' }}
                    >
                      {previewLoading && previewModels.length === 0 ? (
                        <div
                          className="flex items-center gap-2 px-2.5 py-2 text-[12px]"
                          style={{ color: 'var(--text-muted)' }}
                        >
                          <RefreshCw size={12} strokeWidth={1.7} className="animate-spin" />
                          <span>Loading models from CLI…</span>
                        </div>
                      ) : previewModels.length === 0 ? (
                        <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                          <span className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                            {previewInstalled ? 'No models detected' : 'CLI not installed'}
                          </span>
                          {previewInstalled && onRefreshModels && (
                            <button
                              type="button"
                              onClick={onRefreshModels}
                              className="kumpanya-press inline-flex items-center gap-1 rounded-[6px] border px-2 py-0.5 text-[11px] hover:bg-[var(--bg-hover)]"
                              style={{
                                borderColor: 'var(--border)',
                                color: 'var(--text-secondary)',
                              }}
                            >
                              <RefreshCw size={12} strokeWidth={1.7} />
                              <span>Rescan</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <div className="space-y-1">
                          {sections.map((section, sectionIdx) => (
                            <div
                              key={section.name ?? `group-${sectionIdx}`}
                              className="space-y-0.5"
                            >
                              {hasNamedGroups && section.name && (
                                <div
                                  className="px-2.5 pt-1 text-[12px] font-medium"
                                  style={{ color: 'var(--text-muted)' }}
                                >
                                  {section.name}
                                </div>
                              )}
                              {section.items.map((preset) => {
                                const selected =
                                  provider === previewProvider && preset === activePreset;
                                const showId = preset.label !== preset.id;
                                return (
                                  <button
                                    key={preset.id}
                                    type="button"
                                    disabled={previewDisabled}
                                    onClick={() => handleSelect(previewProvider, preset.id)}
                                    title={preset.description}
                                    className="flex w-full items-center justify-between gap-2 rounded-[6px] px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)] disabled:cursor-not-allowed disabled:opacity-45"
                                  >
                                    <div className="min-w-0">
                                      <div
                                        className="truncate text-[12px] font-medium"
                                        style={{
                                          color: selected
                                            ? 'var(--accent)'
                                            : 'var(--text-primary)',
                                        }}
                                      >
                                        {preset.label}
                                      </div>
                                      {showId && (
                                        <div
                                          className="no-ligatures truncate font-mono text-[11px]"
                                          style={{ color: 'var(--text-muted)' }}
                                        >
                                          {preset.id}
                                        </div>
                                      )}
                                    </div>
                                    {selected && (
                                      <Check
                                        size={12}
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
                  </div>

                  {/* Custom model ID */}
                  <form
                    onSubmit={applyCustom}
                    className="flex items-center gap-1 border-t p-1.5"
                    style={{ borderColor: 'var(--border-subtle)' }}
                  >
                    <input
                      type="text"
                      disabled={previewDisabled}
                      value={customDraft}
                      onChange={(e) => setCustomDraft(e.target.value)}
                      placeholder={`Custom ${PROVIDER_SHORT_LABELS[previewProvider]} model ID…`}
                      className="no-ligatures h-7 min-w-0 flex-1 rounded-[6px] border px-2 font-mono text-[11px] outline-none focus:border-[var(--accent)] disabled:opacity-45"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-primary)',
                      }}
                    />
                    <button
                      type="submit"
                      disabled={previewDisabled}
                      className="kumpanya-btn kumpanya-btn-primary kumpanya-btn-sm"
                    >
                      Set
                    </button>
                  </form>
                </div>
              </div>
            )}
          </div>
        </>,
          document.body,
        )}
    </div>
  );
}

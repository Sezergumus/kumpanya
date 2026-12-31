import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, RefreshCw, Search, Star } from 'lucide-react';
import {
  EFFORT_LABELS,
  findModelPreset,
  isSameModel,
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  type DetectedCli,
  type EffortLevel,
  type ProviderId,
} from '@kumpanya/protocol';
import { anchorRect } from '../lib/anchorRect';
import { toggleFavorite, useFavoriteModels } from '../lib/favoriteModels';
import { getSupportedEfforts } from './EffortSelector';
import { ProviderIcon } from './ProviderIcon';

const MARGIN = 12;
const GAP = 6;
const HEIGHT = 348;
const WIDTH = 568;
const EFFORT_WIDTH = 176;

type Tab = 'favorites' | ProviderId;

interface Row {
  provider: ProviderId;
  /** Null leaves the choice to the CLI. */
  model: string | null;
  label: string;
  hint?: string;
  title?: string;
  /** Starts a new part of the list. */
  heading?: string;
}

/** One button for CLI, model and reasoning in a message box. */
export function ModelMenu({
  provider,
  model,
  effort,
  clis,
  prefix,
  onChange,
  onEffortChange,
  onRefresh,
}: {
  provider: ProviderId;
  model?: string;
  effort?: EffortLevel;
  clis: DetectedCli[];
  /** Says whose model this is, when it is not the bot's. */
  prefix?: string;
  onChange: (provider: ProviderId, model: string | null) => void;
  /** Left out where reasoning cannot be chosen. */
  onEffortChange?: (effort: EffortLevel | null) => void;
  onRefresh?: () => void;
}) {
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const favorites = useFavoriteModels();
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<Tab>(provider);
  const [search, setSearch] = useState('');
  const [marked, setMarked] = useState(-1);
  const [pos, setPos] = useState<{ left: number; top: number; width: number; height: number } | null>(null);

  const cliOf = (id: ProviderId) => clis.find((c) => c.id === id);
  const presetOf = (id: ProviderId, name: string) => findModelPreset(id, cliOf(id)?.models, name);
  const efforts = getSupportedEfforts(provider, model, clis);
  const shownEffort = effort && efforts.levels.includes(effort) ? effort : efforts.defaultEffort;
  const modelLabel = model ? (presetOf(provider, model)?.label ?? model) : PROVIDER_LABELS[provider];

  const close = () => {
    setOpen(false);
    triggerRef.current?.focus();
  };
  const toggle = () => {
    if (open) return close();
    setTab(provider);
    setSearch('');
    setMarked(-1);
    setOpen(true);
  };

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const rect = anchorRect(trigger);
      const { innerWidth, innerHeight } = window;
      const wanted = onEffortChange ? WIDTH : WIDTH - EFFORT_WIDTH;
      const width = Math.min(wanted, innerWidth - MARGIN * 2);
      const height = Math.min(HEIGHT, innerHeight - MARGIN * 2);
      const above = rect.top - GAP - height;
      const below = rect.bottom + GAP;
      const lowest = innerHeight - height - MARGIN;
      setPos({
        width,
        height,
        left: Math.max(MARGIN, Math.min(rect.right - width, innerWidth - width - MARGIN)),
        // Where neither side has the room, the menu covers its button.
        top: above >= MARGIN ? above : below <= lowest ? below : MARGIN,
      });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
    // Another model can bring a hint below the box, which moves the button.
  }, [open, onEffortChange === undefined, provider, model]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopImmediatePropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  const query = search.trim().toLowerCase();
  const rows: Row[] = [];
  if (open && query) {
    for (const id of PROVIDER_ORDER) {
      const cli = cliOf(id);
      if (!cli?.installed) continue;
      const fitsCli = PROVIDER_LABELS[id].toLowerCase().includes(query);
      for (const m of cli.models) {
        if (!fitsCli && ![m.id, m.label, m.group ?? ''].some((text) => text.toLowerCase().includes(query))) continue;
        rows.push({ provider: id, model: m.id, label: m.label, hint: m.group, title: m.id });
      }
    }
    // Some models work without being in the list of their CLI.
    const typed = search.trim();
    const target = tab === 'favorites' ? provider : tab;
    if (!/\s/.test(typed) && !rows.some((row) => row.model === typed) && cliOf(target)?.installed) {
      rows.push({ provider: target, model: typed, label: `Use "${typed}"`, hint: 'By its ID' });
    }
  } else if (open && tab === 'favorites') {
    for (const { provider: id, model: name } of favorites) {
      if (!cliOf(id)?.installed) continue;
      rows.push({ provider: id, model: name, label: presetOf(id, name)?.label ?? name, title: name });
    }
  } else if (open && tab !== 'favorites' && cliOf(tab)?.installed) {
    rows.push({ provider: tab, model: null, label: 'Default', hint: 'Set in the CLI' });
    let group: string | undefined;
    for (const m of cliOf(tab)!.models) {
      rows.push({
        provider: tab,
        model: m.id,
        label: m.label,
        title: m.description ? `${m.id}\n${m.description}` : m.id,
        heading: m.group !== group ? m.group : undefined,
      });
      group = m.group;
    }
  }
  const isChosen = (row: Row) =>
    row.provider === provider &&
    (row.model && model ? isSameModel(provider, row.model, model) : row.model === (model ?? null));
  const isFavorite = (row: Row) =>
    favorites.some(
      (f) => f.provider === row.provider && row.model !== null && isSameModel(f.provider, f.model, row.model),
    );

  const pick = (row: Row) => {
    // The menu stays, so that the reasoning can be set for the new model.
    if (isChosen(row)) close();
    else onChange(row.provider, row.model);
  };

  // The model in use is in sight when the menu opens.
  useEffect(() => {
    if (!open || !pos) return;
    listRef.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: 'center' });
  }, [open, pos !== null, tab]);
  useEffect(() => {
    listRef.current?.querySelector('[data-marked]')?.scrollIntoView({ block: 'nearest' });
  }, [marked]);

  const showTab = (next: Tab) => {
    setTab(next);
    setSearch('');
    setMarked(-1);
    inputRef.current?.focus();
  };
  const railButton = (id: Tab, label: string, icon: React.ReactNode, isOff = false) => {
    const isShown = tab === id && !query;
    return (
      <button
        key={id}
        type="button"
        role="tab"
        aria-selected={isShown}
        aria-label={label}
        title={isOff ? `${label}, not installed` : label}
        onClick={() => showTab(id)}
        className={`relative grid h-8 w-8 place-items-center rounded-[8px] ${
          isShown ? 'bg-[var(--sl)]' : 'hover:bg-[var(--hv)]'
        }`}
        style={{ color: isShown ? 'var(--ink)' : 'var(--mu)' }}
      >
        <span className={isOff ? 'opacity-40' : ''}>{icon}</span>
      </button>
    );
  };

  const emptyText = query
    ? 'No model with this name.'
    : tab === 'favorites'
      ? 'Star a model to keep it here.'
      : `${PROVIDER_LABELS[tab]} is not installed.`;
  const tabCli = tab === 'favorites' ? undefined : cliOf(tab);
  const rowClass =
    'flex h-8 w-full items-center gap-2 rounded-[8px] px-2.5 text-left text-[13px] hover:bg-[var(--hv)]';

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${PROVIDER_LABELS[provider]}${model ? `, ${modelLabel}` : ', default model'}. Click to change the model${onEffortChange ? ' or reasoning' : ''}.`}
        onClick={toggle}
        className={`kumpanya-press inline-flex h-7 min-w-0 items-center gap-1.5 rounded-[8px] px-2 text-[13px] whitespace-nowrap hover:bg-[var(--hv)] ${
          open ? 'bg-[var(--hv)]' : ''
        }`}
      >
        <ProviderIcon provider={provider} size={14} decorative />
        {prefix && (
          <span className="shrink-0 @max-[440px]:hidden" style={{ color: 'var(--mu)' }}>
            {prefix}
          </span>
        )}
        <span className="min-w-0 max-w-[200px] truncate font-medium" style={{ color: 'var(--ink)' }}>
          {modelLabel}
        </span>
        {onEffortChange && shownEffort && (
          <span className="shrink-0 @max-[380px]:hidden" style={{ color: 'var(--mu)' }}>
            {EFFORT_LABELS[shownEffort]}
          </span>
        )}
      </button>

      {open &&
        pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[70]" onClick={close} />
            <div
              role="dialog"
              aria-label="Model"
              className="kumpanya-popover-up fixed z-[80] flex overflow-hidden rounded-[12px] border"
              style={{
                ...pos,
                backgroundColor: 'var(--in)',
                borderColor: 'var(--l2)',
                color: 'var(--ink)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              <div
                role="tablist"
                aria-label="Where the models come from"
                aria-orientation="vertical"
                className="flex w-12 shrink-0 flex-col items-center gap-1 overflow-y-auto border-r py-2 kumpanya-no-scrollbar"
                style={{ borderColor: 'var(--ln)' }}
              >
                {railButton('favorites', 'Favorites', <Star size={16} strokeWidth={1.7} fill={tab === 'favorites' ? 'currentColor' : 'none'} />)}
                {PROVIDER_ORDER.map((id) =>
                  railButton(id, PROVIDER_LABELS[id], <ProviderIcon provider={id} size={16} decorative />, !cliOf(id)?.installed),
                )}
              </div>

              <div className="flex min-w-0 flex-1 flex-col">
                <div className="flex h-11 shrink-0 items-center gap-2 border-b pr-2 pl-3.5" style={{ borderColor: 'var(--ln)' }}>
                  <Search size={14} strokeWidth={1.7} className="shrink-0" style={{ color: 'var(--mu)' }} />
                  <input
                    ref={inputRef}
                    type="text"
                    autoFocus
                    spellCheck={false}
                    value={search}
                    placeholder="Search models…"
                    aria-label="Search models"
                    onChange={(e) => {
                      setSearch(e.target.value);
                      setMarked(e.target.value.trim() ? 0 : -1);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
                        e.preventDefault();
                        if (rows.length === 0) return;
                        const from = marked < 0 ? rows.findIndex(isChosen) : marked;
                        const step = e.key === 'ArrowDown' ? 1 : -1;
                        setMarked(from < 0 && step < 0 ? rows.length - 1 : (from + step + rows.length) % rows.length);
                      } else if (e.key === 'Enter') {
                        e.preventDefault();
                        const row = rows[marked];
                        if (row && !isChosen(row)) onChange(row.provider, row.model);
                        close();
                      }
                    }}
                    className="h-7 min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-[var(--fa)]"
                  />
                  {onRefresh && (
                    <button
                      type="button"
                      title="Look for new CLIs and models"
                      aria-label="Look for new CLIs and models"
                      onClick={onRefresh}
                      className="kumpanya-icon-btn kumpanya-icon-btn-sm"
                    >
                      <RefreshCw size={12} strokeWidth={1.7} />
                    </button>
                  )}
                </div>
                <div ref={listRef} role="listbox" aria-label="Models" className="min-h-0 flex-1 overflow-y-auto p-1.5">
                  {rows.length === 0 && (
                    <p className="grid h-full place-items-center px-4 text-center text-[12px]" style={{ color: 'var(--mu)' }}>
                      {emptyText}
                    </p>
                  )}
                  {rows.map((row, index) => {
                    const chosen = isChosen(row);
                    const starred = isFavorite(row);
                    return (
                      <React.Fragment key={`${row.provider} ${row.model ?? ''}`}>
                        {row.heading && (
                          <div className="px-2.5 pt-2 pb-1 text-[12px]" style={{ color: 'var(--mu)' }}>
                            {row.heading}
                          </div>
                        )}
                        <div className="group/model relative">
                          <button
                            type="button"
                            role="option"
                            aria-selected={chosen}
                            data-marked={index === marked ? '' : undefined}
                            title={row.title}
                            onClick={() => pick(row)}
                            className={`${rowClass} ${row.model ? 'pr-9' : ''} ${
                              chosen ? 'bg-[var(--sl)]' : index === marked ? 'bg-[var(--hv)]' : ''
                            }`}
                          >
                            {(query || tab === 'favorites') && <ProviderIcon provider={row.provider} size={14} decorative />}
                            <span className={`min-w-0 truncate ${chosen ? 'font-medium' : ''}`}>{row.label}</span>
                            {row.hint && (
                              <span className="ml-auto min-w-0 shrink-[2] truncate text-[12px]" style={{ color: 'var(--mu)' }}>
                                {row.hint}
                              </span>
                            )}
                          </button>
                          {row.model && (
                            <button
                              type="button"
                              aria-pressed={starred}
                              aria-label={starred ? `Remove ${row.label} from favorites` : `Add ${row.label} to favorites`}
                              title={starred ? 'Remove from favorites' : 'Add to favorites'}
                              onClick={() => toggleFavorite(row.provider, row.model!)}
                              className={`absolute top-1 right-1 grid h-6 w-6 place-items-center rounded-[6px] hover:bg-[var(--hv)] focus-visible:opacity-100 ${
                                starred ? '' : 'opacity-0 group-hover/model:opacity-100'
                              }`}
                              style={{ color: starred ? 'var(--ink)' : 'var(--mu)' }}
                            >
                              <Star size={12} strokeWidth={1.7} fill={starred ? 'currentColor' : 'none'} />
                            </button>
                          )}
                        </div>
                      </React.Fragment>
                    );
                  })}
                  {!query && tabCli?.installed && tabCli.models.length === 0 && (
                    <p role="status" className="px-2.5 py-2 text-[12px]" style={{ color: 'var(--mu)' }}>
                      {tabCli.modelsLoading ? 'Loading the models…' : 'The CLI did not list any models.'}
                    </p>
                  )}
                </div>
              </div>

              {onEffortChange && (
                <div
                  className="flex shrink-0 flex-col border-l"
                  style={{ width: Math.min(EFFORT_WIDTH, pos.width * 0.36), borderColor: 'var(--ln)' }}
                >
                  <div
                    className="flex h-11 shrink-0 items-center gap-3 border-b px-3.5 text-[13px]"
                    style={{ borderColor: 'var(--ln)', color: 'var(--mu)' }}
                  >
                    Reasoning
                  </div>
                  <div role="listbox" aria-label="Reasoning" className="min-h-0 flex-1 overflow-y-auto p-1.5">
                    {efforts.requiresModel || efforts.levels.length === 0 ? (
                      <p className="px-2 py-1.5 text-[12px] leading-[1.5]" style={{ color: 'var(--mu)' }}>
                        {efforts.requiresModel ? 'Choose a model first.' : 'This model has no levels.'}
                      </p>
                    ) : (
                      [...(efforts.defaultEffort ? [] : [null]), ...efforts.levels].map((level) => {
                        const isDefault = level !== null && level === efforts.defaultEffort;
                        const chosen = level === (shownEffort ?? null);
                        return (
                          <button
                            key={level ?? 'default'}
                            type="button"
                            role="option"
                            aria-selected={chosen}
                            onClick={() => {
                              onEffortChange(isDefault ? null : level);
                              close();
                            }}
                            className={rowClass}
                          >
                            <span className={`min-w-0 flex-1 truncate ${chosen ? 'font-medium' : ''}`}>
                              {level ? EFFORT_LABELS[level] : 'Default'}
                            </span>
                            {isDefault && !chosen && (
                              <span className="text-[12px]" style={{ color: 'var(--mu)' }}>
                                Default
                              </span>
                            )}
                            {chosen && <Check size={14} strokeWidth={1.7} className="shrink-0" />}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { Check, Ellipsis, Moon, Play, Plus, SlidersHorizontal, Sun } from 'lucide-react';
import { THEME_FILE_ENDING, type AppSettings, type DetectedCli, type OwnTheme } from '@kumpanya/protocol';
import { anchorRect } from '../lib/anchorRect';
import type { DaemonClient } from '../lib/client';
import { getThemeInfo, THEME_GROUPS, useShownLook, type AnyThemeId, type Side } from '../lib/look';
import { setOwnThemes, useOwnThemes } from '../lib/ownThemes';
import { createMotion, type SceneInfo } from '../lib/scene';
import { openDraft, useThemeDraft } from '../lib/themeDraft';
import { copyTheme, createPlain, exportTheme, importTheme } from '../lib/themeFiles';
import { Button, IconButton } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { ContextMenu, type ContextMenuItem } from './ContextMenu';
import { CreateThemeDialog } from './CreateThemeDialog';
import { Switch } from './Switch';
import { BotAvatar } from './BotAvatar';
import { ThemeEditor } from './ThemeEditor';
import { THEME_MAKER_AVATAR } from './ThemeMaker';
import { Weather } from './Weather';

/** What moves in a scene, over its picture on the card. */
function MovingPicture({ scene }: { scene: SceneInfo }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context || !scene.motion) return;
    const { motion, pixel, picture } = scene;
    let timer: number | undefined;
    const image = new Image();
    image.onload = () => {
      const layer = createMotion(motion, pixel, image);
      canvas.width = layer.width;
      canvas.height = layer.height;
      context.imageSmoothingEnabled = !pixel;
      let ticks = 0;
      const draw = () => {
        context.clearRect(0, 0, layer.width, layer.height);
        layer.draw(context, ticks / layer.rate);
        ticks += 1;
      };
      draw();
      timer = window.setInterval(draw, 1000 / layer.rate);
    };
    image.src = picture;
    return () => {
      image.onload = null;
      window.clearInterval(timer);
    };
  }, [scene]);
  return <canvas ref={ref} className="absolute inset-0 h-full w-full object-cover" />;
}

function isAnimated(id: AnyThemeId, side?: Side): boolean {
  const { scene, own } = getThemeInfo(id, side);
  return Boolean(scene?.motion) || (own !== undefined && own.motion !== 'none');
}

/** The window in small: sidebar, message box and the accent on the button. */
function ThemePreview({ id, moves, forSide }: { id: AnyThemeId; moves: boolean; forSide?: Side }) {
  const { scene, side, bg, accent, mode, font, own } = getThemeInfo(id, forSide);
  const weather = own?.motion ?? 'none';
  const line = mode === 'dark' ? '#ffffff' : '#1b1c1f';
  return (
    <span
      aria-hidden="true"
      className="relative block aspect-[16/10] w-full overflow-hidden rounded-[8px] bg-cover bg-center"
      style={{
        backgroundColor: bg,
        backgroundImage: scene ? `url(${scene.picture})` : undefined,
        backgroundSize: scene?.zoom && scene.zoom > 100 ? `${scene.zoom}%` : undefined,
        backgroundPosition: scene?.focus && `${scene.focus.x}% ${scene.focus.y}%`,
      }}
    >
      {scene && moves && <MovingPicture scene={scene} />}
      {weather !== 'none' && moves && <Weather kind={weather} dark={mode === 'dark'} />}
      {isAnimated(id, forSide) && !moves && (
        <span
          className="absolute top-2 right-2 grid h-6 w-6 place-items-center rounded-full"
          style={{ backgroundColor: '#000000a6', color: '#ffffff' }}
        >
          <Play size={12} strokeWidth={1.7} fill="currentColor" />
        </span>
      )}
      <span
        className="absolute inset-y-0 left-0 flex w-[22%] flex-col gap-1.5 px-2.5 pt-3"
        style={{ backgroundColor: scene ? `color-mix(in srgb, ${side} 62%, transparent)` : side }}
      >
        {[70, 100, 82, 92].map((width) => (
          <span
            key={width}
            className="h-1 rounded-full"
            style={{ width: `${width}%`, backgroundColor: line, opacity: 0.28 }}
          />
        ))}
      </span>
      {font && (
        <span className="absolute top-3 left-[32%] text-[28px] leading-none" style={{ fontFamily: font, color: accent }}>
          Aa
        </span>
      )}
      <span
        className="absolute bottom-3 left-[32%] flex h-7 w-[58%] items-center justify-between rounded-[6px] pr-1.5 pl-2.5"
        style={{ backgroundColor: bg, boxShadow: `0 0 0 1px color-mix(in srgb, ${line} 14%, transparent)` }}
      >
        <span className="h-1 w-2/5 rounded-full" style={{ backgroundColor: line, opacity: 0.28 }} />
        <span className="h-4 w-4 rounded-[4px]" style={{ backgroundColor: accent }} />
      </span>
    </span>
  );
}

const SIDES: { side: Side; label: string; Icon: typeof Sun }[] = [
  { side: 'light', label: 'Light theme', Icon: Sun },
  { side: 'dark', label: 'Dark theme', Icon: Moon },
];

interface CardProps {
  id: AnyThemeId;
  active: boolean;
  canMove: boolean;
  /** The card shows the theme as it looks on this side. */
  side: Side;
  /** Also chosen for the other side. */
  onOther: boolean;
  onSelect: () => void;
  onMenu: (x: number, y: number) => void;
}

function ThemeCard({ id, active, canMove, side, onOther, onSelect, onMenu }: CardProps) {
  const [hovered, setHovered] = useState(false);
  const { label } = getThemeInfo(id, side);
  const other = SIDES.find((s) => s.side !== side)!;
  return (
    <div className="relative" onMouseEnter={() => setHovered(true)} onMouseLeave={() => setHovered(false)}>
      <button
        type="button"
        role="radio"
        aria-checked={active}
        title={isAnimated(id, side) ? 'Animated' : undefined}
        onClick={onSelect}
        onContextMenu={(e) => {
          e.preventDefault();
          onMenu(e.clientX, e.clientY);
        }}
        className="w-full cursor-pointer rounded-[12px] p-2 text-left transition-colors hover:bg-[var(--hv)]"
        style={{
          backgroundColor: 'var(--in)',
          boxShadow: active ? '0 0 0 2px var(--ac)' : '0 0 0 1px var(--l2)',
        }}
      >
        <ThemePreview id={id} moves={canMove && hovered} forSide={side} />
        <span
          className="flex h-8 items-center gap-1.5 pt-1 pr-8 pl-1 text-[13px] font-medium"
          style={{ color: 'var(--ink)' }}
        >
          <span className="truncate">{label}</span>
          {active && <Check size={14} strokeWidth={2} className="shrink-0" style={{ color: 'var(--ac-fg)' }} />}
          {onOther && (
            <span title={other.label} className="shrink-0" style={{ color: 'var(--mu)' }}>
              <other.Icon size={14} strokeWidth={1.7} aria-label={other.label} />
            </span>
          )}
        </span>
      </button>
      <IconButton
        aria-label={`More for ${label}`}
        aria-haspopup="menu"
        className="!absolute right-2 bottom-1.5"
        onClick={(e) => {
          const { left, bottom } = anchorRect(e.currentTarget);
          onMenu(left, bottom + 4);
        }}
      >
        <Ellipsis size={16} strokeWidth={1.7} />
      </IconButton>
    </div>
  );
}

/** Every theme. A click puts it on the window and keeps it. While one is made, the page is its editor. */
export function ThemesPage({
  settings,
  client,
  clis,
  side,
  onSide,
  onSelect,
  onSettings,
  onAdjust,
  onNotify,
}: {
  settings: AppSettings;
  client: DaemonClient | null;
  clis: DetectedCli[];
  /** The side a click chooses a theme for. */
  side: Side;
  onSide: (side: Side) => void;
  /** Without a side for the one on the window. */
  onSelect: (theme: AnyThemeId, side?: Side | 'both') => void;
  onSettings: (settings: AppSettings) => void;
  onAdjust: () => void;
  onNotify: (message: string, tone?: 'error') => void;
}) {
  const { look, side: windowSide } = useShownLook();
  const ownThemes = useOwnThemes();
  const draft = useThemeDraft();
  const [creating, setCreating] = useState(false);
  const [menu, setMenu] = useState<{ id: AnyThemeId; x: number; y: number } | null>(null);
  const [deleting, setDeleting] = useState<OwnTheme | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const canMove = look.motion && !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const { customStyles } = settings.themeOptions;

  const setCustomStyles = async (on: boolean) => {
    if (!client) return;
    try {
      onSettings(await client.rpc('settings.update', { themeOptions: { ...settings.themeOptions, customStyles: on } }));
    } catch {
      onNotify('The setting could not be saved', 'error');
    }
  };

  if (draft) {
    return (
      <ThemeEditor
        key={draft.theme.id}
        draft={draft}
        client={client}
        clis={clis}
        defaultProvider={settings.defaultProvider}
        stylesOn={customStyles}
        onStylesOn={() => void setCustomStyles(true)}
        onSave={async (theme) => {
          if (!client) throw new Error('Kumpanya is not ready yet. Try again in a moment.');
          setOwnThemes(await client.rpc('theme.save', theme));
          onSelect(theme.id);
        }}
      />
    );
  }

  const openFile = async (file: File | undefined) => {
    if (!file) return;
    setFileError(null);
    try {
      openDraft(await importTheme(file), 'import');
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Could not read the file');
    }
  };

  const remove = async (theme: OwnTheme) => {
    setDeleting(null);
    if (!client) return;
    try {
      const { themes, settings: next } = await client.rpc('theme.delete', { id: theme.id });
      // The settings first: until then the deleted theme is still in use.
      onSettings(next);
      setOwnThemes(themes);
    } catch {
      onNotify('The theme could not be deleted', 'error');
    }
  };

  const getMenuItems = (id: AnyThemeId): ContextMenuItem[] => {
    const { own } = getThemeInfo(id);
    const copy: ContextMenuItem = { id: 'copy', label: 'Make a copy', onSelect: () => openDraft(copyTheme(id), 'new') };
    const ask: ContextMenuItem = {
      id: 'ask',
      label: 'Ask the theme maker',
      onSelect: () => openDraft(own ?? copyTheme(id), own ? 'edit' : 'new', 'ask'),
    };
    const both: ContextMenuItem = { id: 'both', label: 'Use for light and dark', onSelect: () => onSelect(id, 'both') };
    if (!own) return [both, copy, ask];
    return [
      both,
      { id: 'edit', label: 'Edit', onSelect: () => openDraft(own, 'edit') },
      ask,
      copy,
      { id: 'export', label: 'Export…', onSelect: () => exportTheme(own) },
      { type: 'separator', id: 'line' },
      { id: 'delete', label: 'Delete', danger: true, onSelect: () => setDeleting(own) },
    ];
  };

  const card = (id: AnyThemeId) => (
    <ThemeCard
      key={id}
      id={id}
      active={id === (side === 'light' ? settings.lightTheme : settings.darkTheme)}
      canMove={canMove}
      side={side}
      onOther={id === (side === 'light' ? settings.darkTheme : settings.lightTheme)}
      onSelect={() => onSelect(id, side)}
      onMenu={(x, y) => setMenu({ id, x, y })}
    />
  );
  const grid = 'grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-4';

  return (
    <div
      className="relative min-h-0 flex-1 overflow-y-auto px-6 pt-4 pb-10 [scrollbar-gutter:stable]"
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragging(false);
        void openFile(e.dataTransfer.files[0]);
      }}
      style={dragging ? { outline: '2px dashed var(--ac)', outlineOffset: '-8px' } : undefined}
    >
      <div className="mx-auto max-w-[1120px]" role="radiogroup" aria-label="Theme">
        <div className="flex items-center justify-between gap-4">
          <div className="flex items-center gap-1" role="group" aria-label="Choose for">
            {SIDES.map(({ side: value, label, Icon }) => (
              <Button key={value} variant="ghost" active={side === value} aria-pressed={side === value} onClick={() => onSide(value)}>
                <Icon size={14} strokeWidth={1.7} />
                <span>{label}</span>
              </Button>
            ))}
          </div>
          <p className="mr-auto text-[13px]" style={{ color: 'var(--mu)' }}>
            {dragging
              ? 'Drop the theme to look at it.'
              : side === windowSide
                ? 'A click changes the window at once.'
                : `Shows when the window is ${side}.`}
          </p>
          <Button variant="secondary" onClick={onAdjust}>
            <SlidersHorizontal size={14} strokeWidth={1.7} />
            <span>Adjust…</span>
          </Button>
        </div>
        <section className="mt-6">
          <div className="mb-3 flex h-8 items-center gap-4">
            <h3 className="mr-auto text-[13px] font-[550]" style={{ color: 'var(--ink)' }}>
              Yours
            </h3>
            {ownThemes.some(({ style }) => style.trim()) && (
              <span className="flex items-center gap-2 text-[13px]" style={{ color: 'var(--mu)' }}>
                Custom styles
                <Switch label="Custom styles" checked={customStyles} onChange={(on) => void setCustomStyles(on)} />
              </span>
            )}
            <Button variant="secondary" onClick={() => fileRef.current?.click()}>
              Import…
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept={THEME_FILE_ENDING}
              hidden
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = '';
                void openFile(file);
              }}
            />
          </div>
          {fileError && (
            <p role="alert" className="mb-3 text-[13px]" style={{ color: 'var(--rd)' }}>
              {fileError}
            </p>
          )}
          <div className={grid}>
            {ownThemes.map(({ id }) => card(id))}
            <button
              type="button"
              onClick={() => setCreating(true)}
              className="flex min-h-[176px] cursor-pointer flex-col items-center justify-center gap-1 rounded-[12px] border border-dashed border-[var(--l2)] text-[13px] transition-colors hover:border-[var(--ac)]"
              style={{ backgroundColor: 'var(--in)', color: 'var(--ink)' }}
            >
              <Plus size={16} strokeWidth={1.7} />
              <span className="font-medium">Create a theme</span>
              <span className="text-[12px]" style={{ color: 'var(--mu)' }}>
                From a picture, a copy or your words
              </span>
            </button>
            <button
              type="button"
              onClick={() => openDraft(createPlain(), 'new', 'ask')}
              className="flex min-h-[176px] cursor-pointer flex-col items-center justify-center gap-1 rounded-[12px] border border-[var(--l2)] px-4 text-center text-[13px] transition-colors hover:border-[var(--ac)]"
              style={{ backgroundColor: 'var(--in)', color: 'var(--ink)' }}
            >
              <BotAvatar avatar={THEME_MAKER_AVATAR} size={48} mood="happy" />
              <span className="font-medium">Theme maker</span>
              <span className="text-[12px]" style={{ color: 'var(--mu)' }}>
                Tell the bot what you have in mind
              </span>
            </button>
          </div>
        </section>
        {THEME_GROUPS.map(({ title, ids }) => (
          <section key={title} className="mt-6">
            <h3 className="mb-3 text-[13px] font-[550]" style={{ color: 'var(--ink)' }}>
              {title}
            </h3>
            <div className={grid}>{ids.map(card)}</div>
          </section>
        ))}
      </div>

      {menu && <ContextMenu x={menu.x} y={menu.y} items={getMenuItems(menu.id)} onClose={() => setMenu(null)} />}
      {creating && (
        <CreateThemeDialog
          renderPreview={(id) => <ThemePreview id={id} moves={false} />}
          onCreate={(theme) => {
            setCreating(false);
            openDraft(theme, 'new');
          }}
          onDescribe={() => {
            setCreating(false);
            openDraft(createPlain(), 'new', 'ask');
          }}
          onClose={() => setCreating(false)}
        />
      )}
      <ConfirmDialog
        open={deleting !== null}
        title={`Delete “${deleting?.name}”?`}
        description="The theme cannot be brought back, unless you exported it."
        onConfirm={() => (deleting ? remove(deleting) : undefined)}
        onCancel={() => setDeleting(null)}
      />
    </div>
  );
}

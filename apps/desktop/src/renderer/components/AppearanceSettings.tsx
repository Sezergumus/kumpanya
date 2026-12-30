import React, { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, Minus, Plus } from 'lucide-react';
import { DEFAULT_THEME_OPTIONS, THEME_IDS, type PictureSource } from '@kumpanya/protocol';
import { THEMES, readPictureFile, type Look } from '../lib/look';
import { UI_SCALES, resetUiScale, stepUiScale, useUiScale } from '../lib/uiScale';
import { Button, IconButton } from './Button';
import { Select } from './Select';
import { Switch } from './Switch';

const ACCENTS = ['#2a62e4', '#2f7d5b', '#e08a4f', '#b8405e', '#7a5bd0'];

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-[30px] items-center justify-between gap-4">
      <div>
        <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
          {label}
        </div>
        {hint && (
          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
            {hint}
          </div>
        )}
      </div>
      {children}
    </div>
  );
}

/** Unlike the theme, the size is kept at once: the same keys work without this dialog. */
function SizeRow() {
  const scale = useUiScale();
  const mod = window.kumpanyaHost?.platform === 'darwin' ? '⌘' : 'Ctrl';
  return (
    <Row label="Interface size" hint={`${mod} and + or -. ${mod} and 0 goes back to 100%.`}>
      <div className="flex items-center gap-1">
        <IconButton
          title="Smaller"
          aria-label="Smaller"
          disabled={scale === UI_SCALES[0]}
          onClick={() => stepUiScale(-1)}
        >
          <Minus size={15} strokeWidth={1.7} />
        </IconButton>
        <button
          type="button"
          title="Back to 100%"
          onClick={resetUiScale}
          className="tabular-nums h-[28px] w-[50px] rounded-[7px] text-[13px] transition-colors hover:bg-[var(--hv)]"
          style={{ color: 'var(--ink)' }}
        >
          {scale}%
        </button>
        <IconButton
          title="Larger"
          aria-label="Larger"
          disabled={scale === UI_SCALES[UI_SCALES.length - 1]}
          onClick={() => stepUiScale(1)}
        >
          <Plus size={15} strokeWidth={1.7} />
        </IconButton>
      </div>
    </Row>
  );
}

/** Theme choices. Every change shows on the window at once and is kept only by Save. */
export function AppearanceSettings({
  look,
  ownPicture,
  onChange,
}: {
  look: Look;
  ownPicture: string | null;
  onChange: (look: Look, ownPicture: string | null) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const info = THEMES[look.theme];
  const accent = look.accent ?? info.accent;
  const hasPicture = look.picture === 'own' ? ownPicture !== null : look.picture === 'theme' && Boolean(info.scene);
  const set = (patch: Partial<Look>) => onChange({ ...look, ...patch }, ownPicture);

  // While a strength slider is in use, the window shows the screen it belongs to.
  const peek = (screen: 'new' | 'chat' | null) => {
    if (screen) document.documentElement.dataset.peek = screen;
    else delete document.documentElement.dataset.peek;
  };
  useEffect(() => () => peek(null), []);

  const chooseFile = async (file: File | undefined) => {
    if (!file) return;
    setFileError(null);
    try {
      onChange({ ...look, picture: 'own' }, await readPictureFile(file));
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Could not open the picture');
    }
  };

  const slider = (
    label: string,
    key: 'strength' | 'chatStrength' | 'sidebarTint',
    [min, max]: [number, number],
    screen: 'new' | 'chat' | null,
  ) => (
    <Row label={label}>
      <input
        type="range"
        aria-label={label}
        min={min}
        max={max}
        value={look[key]}
        onFocus={() => peek(screen)}
        onBlur={() => peek(null)}
        onChange={(e) => set({ [key]: Number(e.target.value) })}
        className="w-[170px] cursor-pointer"
        style={{ accentColor: 'var(--ac)' }}
      />
    </Row>
  );

  const swatches = [info.accent, ...ACCENTS.filter((color) => color !== info.accent)];
  const isCustomAccent = !swatches.includes(accent);
  const sources: { value: PictureSource; label: string }[] = [
    ...(info.scene ? [{ value: 'theme' as const, label: `${info.label} picture` }] : []),
    ...(ownPicture ? [{ value: 'own' as const, label: 'My picture' }] : []),
    { value: 'none', label: 'None' },
  ];

  return (
    <div className="space-y-5">
      {window.kumpanyaHost && (
        <>
          <SizeRow />
          <div className="border-t" style={{ borderColor: 'var(--ln)' }} />
        </>
      )}

      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-x-3 gap-y-2.5">
        {THEME_IDS.map((id) => {
          const theme = THEMES[id];
          const active = look.theme === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={active}
              // A theme starts with its own color and picture. A picture of the user's own stays.
              onClick={() =>
                set({ theme: id, accent: null, picture: look.picture === 'own' ? 'own' : 'theme' })
              }
              className="cursor-pointer text-left text-[12.5px]"
              style={{ color: active ? 'var(--ink)' : 'var(--mu)', fontWeight: active ? 550 : 400 }}
            >
              <span
                className="relative mb-1.5 block h-[74px] rounded-[9px] bg-cover bg-center"
                style={{
                  backgroundImage: theme.scene
                    ? `url(${theme.scene})`
                    : `linear-gradient(90deg, ${theme.side} 30%, ${theme.bg} 30%)`,
                  boxShadow: active
                    ? '0 0 0 2px var(--in), 0 0 0 4px var(--ac)'
                    : '0 0 0 1px var(--l2)',
                }}
              >
                <span
                  className="absolute right-2 bottom-2 h-[13px] w-[13px] rounded-full"
                  style={{ backgroundColor: theme.accent, boxShadow: '0 0 0 1.5px #ffffff99' }}
                />
              </span>
              {theme.label}
            </button>
          );
        })}
      </div>

      <div className="border-t" style={{ borderColor: 'var(--ln)' }} />

      <Row label="Accent color">
        <div className="flex items-center gap-2">
          {swatches.map((color) => (
            <button
              key={color}
              type="button"
              aria-label={`Accent ${color}`}
              aria-pressed={accent === color}
              onClick={() => set({ accent: color === info.accent ? null : color })}
              className="grid h-[20px] w-[20px] cursor-pointer place-items-center rounded-full"
              style={{ backgroundColor: color, color: '#ffffff' }}
            >
              {accent === color && <Check size={12} strokeWidth={2.6} />}
            </button>
          ))}
          <label
            title="Choose any color"
            className="relative grid h-[20px] w-[20px] cursor-pointer place-items-center rounded-full"
            style={{
              background: isCustomAccent
                ? accent
                : 'conic-gradient(#e5534b, #e2a24a, #4cc07c, #4a8af4, #a06be0, #e5534b)',
              color: '#ffffff',
            }}
          >
            {isCustomAccent && <Check size={12} strokeWidth={2.6} />}
            <input
              type="color"
              aria-label="Choose any accent color"
              value={accent}
              onChange={(e) => set({ accent: e.target.value })}
              className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
            />
          </label>
        </div>
      </Row>

      <Row label="Background picture">
        <div className="flex items-center gap-2">
          {sources.length > 1 && (
            <Select
              ariaLabel="Background picture"
              size="md"
              minMenuWidth={150}
              value={hasPicture ? look.picture : 'none'}
              onChange={(picture) => set({ picture })}
              options={sources}
            />
          )}
          <Button variant="secondary" onClick={() => fileRef.current?.click()}>
            <ImagePlus size={14} strokeWidth={1.7} />
            <span>Choose…</span>
          </Button>
          <input
            ref={fileRef}
            type="file"
            accept="image/*"
            hidden
            onChange={(e) => {
              void chooseFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>
      </Row>
      {fileError && (
        <p role="alert" className="!mt-1.5 text-[12.5px]" style={{ color: 'var(--rd)' }}>
          {fileError}
        </p>
      )}

      {hasPicture && (
        <div className="space-y-2">
          <Row label="Pixel effect">
            <Switch label="Pixel effect" checked={look.pixels} onChange={(pixels) => set({ pixels })} />
          </Row>
          {slider('Strength on the start screen', 'strength', [20, 100], 'new')}
          {slider('Strength in a chat', 'chatStrength', [0, 60], 'chat')}
          {slider('Sidebar tint', 'sidebarTint', [20, 100], null)}
          <button
            type="button"
            onClick={() => {
              const { pixels, strength, chatStrength, sidebarTint } = DEFAULT_THEME_OPTIONS;
              set({ pixels, strength, chatStrength, sidebarTint });
            }}
            className="rounded-[6px] text-[12.5px] hover:underline"
            style={{ color: 'var(--mu)' }}
          >
            Reset picture settings
          </button>
        </div>
      )}
    </div>
  );
}

import React, { useEffect, useRef, useState } from 'react';
import { Check, ImagePlus, Minus, Plus } from 'lucide-react';
import { DEFAULT_THEME_OPTIONS, MAX_TRANSPARENCY, type PictureSource, type ThemeMode } from '@kumpanya/protocol';
import { getSide, getTheme, getThemeInfo, readPictureFile, type Look, type Side } from '../lib/look';
import { UI_SCALES, resetUiScale, stepUiScale, useUiScale } from '../lib/uiScale';
import { ColorPicker } from './ColorPicker';
import { Slider } from './Slider';
import { Button, IconButton } from './Button';
import { Select } from './Select';
import { Switch } from './Switch';
import { TimeField } from './TimeField';

const MODES: { value: ThemeMode; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
  { value: 'schedule', label: 'Schedule' },
];

const ACCENTS = ['#2a62e4', '#2f7d5b', '#e08a4f', '#b8405e', '#7a5bd0'];

function Row({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-4">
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
          <Minus size={16} strokeWidth={1.7} />
        </IconButton>
        <button
          type="button"
          title="Back to 100%"
          onClick={resetUiScale}
          className="tabular-nums h-[28px] w-[50px] rounded-[8px] text-[13px] transition-colors hover:bg-[var(--hv)]"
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
          <Plus size={16} strokeWidth={1.7} />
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
  onBrowseThemes,
}: {
  look: Look;
  ownPicture: string | null;
  onChange: (look: Look, ownPicture: string | null) => void;
  /** Leaves the dialog for the page with all themes, to choose one for this side. */
  onBrowseThemes: (side: Side) => void;
}) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const info = getThemeInfo(getTheme(look), getSide(look));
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
      <Slider
        aria-label={label}
        min={min}
        max={max}
        value={look[key]}
        onFocus={() => peek(screen)}
        onBlur={() => peek(null)}
        onChange={(value) => set({ [key]: value })}
        className="w-[170px]"
      />
    </Row>
  );

  // Electron cannot do this on Linux.
  const canSeeThrough = window.kumpanyaHost && window.kumpanyaHost.platform !== 'linux';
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

      <Row
        label="Color scheme"
        hint={look.mode === 'system' ? 'Follows the setting of your computer' : look.mode === 'schedule' ? 'Changes with the time of the day' : undefined}
      >
        <div
          role="radiogroup"
          aria-label="Color scheme"
          className="flex h-8 items-center gap-0.5 rounded-[8px] p-0.5"
          style={{ backgroundColor: 'var(--sl)' }}
        >
          {MODES.map(({ value, label }) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={look.mode === value}
              onClick={() => set({ mode: value })}
              className="h-7 cursor-pointer rounded-[6px] px-3 text-[13px]"
              style={{
                color: look.mode === value ? 'var(--ink)' : 'var(--mu)',
                backgroundColor: look.mode === value ? 'var(--bb)' : undefined,
                boxShadow: look.mode === value ? 'inset 0 0 0 1px var(--l2)' : undefined,
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </Row>

      {look.mode === 'schedule' && (
        <Row label="Times">
          <div className="flex items-center gap-2 text-[13px]" style={{ color: 'var(--mu)' }}>
            Light from
            <TimeField label="Light from" value={look.lightFrom} onChange={(lightFrom) => set({ lightFrom })} />
            <span className="ml-2">Dark from</span>
            <TimeField label="Dark from" value={look.darkFrom} onChange={(darkFrom) => set({ darkFrom })} />
          </div>
        </Row>
      )}

      {(['light', 'dark'] as const).map((side) => {
        const chosen = getThemeInfo(getTheme(look, side), side);
        return (
          <Row key={side} label={side === 'light' ? 'Light theme' : 'Dark theme'}>
            <Button variant="secondary" onClick={() => onBrowseThemes(side)}>
              <span
                className="h-4 w-6 rounded-[4px] bg-cover bg-center"
                style={{
                  backgroundImage: chosen.scene
                    ? `url(${chosen.scene.picture})`
                    : `linear-gradient(90deg, ${chosen.side} 30%, ${chosen.bg} 30%)`,
                  boxShadow: '0 0 0 1px var(--l2)',
                }}
              />
              <span>{chosen.label}</span>
              <span style={{ color: 'var(--mu)' }}>Change…</span>
            </Button>
          </Row>
        );
      })}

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
              style={{
                backgroundColor: color,
                color: color === '#ffffff' ? '#15171a' : '#ffffff',
                boxShadow: 'inset 0 0 0 1px var(--l2)',
              }}
            >
              {accent === color && <Check size={12} strokeWidth={2.6} />}
            </button>
          ))}
          <ColorPicker
            label="Choose any accent color"
            value={accent}
            onChange={(color) => set({ accent: color })}
            className="grid h-[20px] w-[20px] place-items-center rounded-full"
            style={{
              background: isCustomAccent
                ? accent
                : 'conic-gradient(#e5534b, #e2a24a, #4cc07c, #4a8af4, #a06be0, #e5534b)',
              color: '#ffffff',
            }}
          >
            {isCustomAccent && <Check size={12} strokeWidth={2.6} />}
          </ColorPicker>
        </div>
      </Row>

      {canSeeThrough && (
        <Row label="Window transparency" hint="Shows the apps behind this window">
          <div className="flex items-center gap-3">
            <span className="tabular-nums text-[12px]" style={{ color: 'var(--mu)' }}>
              {look.transparency === 0 ? 'Off' : `${look.transparency}%`}
            </span>
            <Slider
              aria-label="Window transparency"
              min={0}
              max={MAX_TRANSPARENCY}
              step={5}
              value={look.transparency}
              onChange={(transparency) => set({ transparency })}
              className="w-[170px]"
            />
          </div>
        </Row>
      )}

      <Row label="Motion" hint="For themes with a play sign, only while you use this window">
        <Switch label="Motion" checked={look.motion} onChange={(motion) => set({ motion })} />
      </Row>

      <Row label="Custom styles" hint="CSS that comes with themes you made or imported">
        <Switch label="Custom styles" checked={look.customStyles} onChange={(customStyles) => set({ customStyles })} />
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
        <p role="alert" className="!mt-1.5 text-[12px]" style={{ color: 'var(--rd)' }}>
          {fileError}
        </p>
      )}

      {hasPicture && (
        <div className="space-y-2">
          {look.picture === 'own' && (
            <Row label="Pixel effect">
              <Switch label="Pixel effect" checked={look.pixels} onChange={(pixels) => set({ pixels })} />
            </Row>
          )}
          {/* A theme of the user has its own, in its editor. */}
          {!(info.own && look.picture === 'theme') && (
            <>
              {slider('Strength on the start screen', 'strength', [20, 100], 'new')}
              {slider('Strength in a chat', 'chatStrength', [0, 60], 'chat')}
            </>
          )}
          <Row
            label="Picture behind the sidebar"
            hint={look.sidebarPicture ? undefined : 'The sidebar only takes the colors of the picture'}
          >
            <Switch
              label="Picture behind the sidebar"
              checked={look.sidebarPicture}
              onChange={(sidebarPicture) => set({ sidebarPicture })}
            />
          </Row>
          {slider('Sidebar tint', 'sidebarTint', [20, 100], null)}
          <button
            type="button"
            onClick={() => {
              const { pixels, strength, chatStrength, sidebarPicture, sidebarTint } = DEFAULT_THEME_OPTIONS;
              set({ pixels, strength, chatStrength, sidebarPicture, sidebarTint });
            }}
            className="rounded-[6px] text-[12px] hover:underline"
            style={{ color: 'var(--mu)' }}
          >
            Reset picture settings
          </button>
        </div>
      )}
    </div>
  );
}

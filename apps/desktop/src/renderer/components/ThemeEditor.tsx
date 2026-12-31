import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ImagePlus, Redo2, TriangleAlert, Undo2 } from 'lucide-react';
import { MAX_STYLE_LENGTH, MAX_ZOOM, STYLE_PARTS, type DetectedCli, type OwnTheme, type ProviderId } from '@kumpanya/protocol';
import type { DaemonClient } from '../lib/client';
import { isDark } from '../lib/color';
import { previewTheme, readPictureFile } from '../lib/look';
import { isTextWeak } from '../lib/ownThemes';
import { changeDraft, closeDraft, redoDraft, setDraftTab, undoDraft, type ThemeDraft } from '../lib/themeDraft';
import { exportTheme, readEdgeFile } from '../lib/themeFiles';
import { stopThemeMaker } from '../lib/themeMaker';
import { findHardToRead, readStyle } from '../lib/themeStyle';
import { Button, IconButton } from './Button';
import { Collapse } from './Collapse';
import { ColorPicker } from './ColorPicker';
import { PicturePlace } from './PicturePlace';
import { Slider } from './Slider';
import { ThemeMaker } from './ThemeMaker';
import { ThemeSample, type SampleScreen } from './ThemeSample';

type Choices<K extends keyof OwnTheme> = readonly (readonly [OwnTheme[K], string])[];

const EDGES: Choices<'edge'> = [
  ['none', 'None'],
  ['snow', 'Snow'],
  ['key', 'Greek key'],
  ['kilim', 'Kilim'],
  ['lace', 'Lace'],
  ['own', 'Your own…'],
];
const FRAMES: Choices<'frame'> = [
  ['thin', 'Thin'],
  ['double', 'Double'],
  ['gold', 'Gold'],
  ['fade', 'Fade'],
  ['pixel', 'Pixel'],
  ['glow', 'Glow'],
];
const SURFACES: Choices<'surface'> = [
  ['solid', 'Solid'],
  ['glass', 'Glass'],
  ['dots', 'Dots'],
  ['weave', 'Weave'],
];
const BUBBLES: Choices<'bubble'> = [
  ['filled', 'Filled'],
  ['outline', 'Outline'],
  ['dashed', 'Dashed'],
  ['stripe', 'Stripe'],
  ['shadow', 'Shadow'],
];
const CORNERS: Choices<'corners'> = [
  ['sharp', 'Sharp'],
  ['soft', 'Soft'],
  ['round', 'Round'],
];
const FONTS: Choices<'font'> = [
  ['plain', 'Plain'],
  ['book', 'Book'],
  ['code', 'Code'],
];
const FILLS: Choices<'code'> = [
  ['filled', 'Filled'],
  ['outline', 'Outline'],
];
const MOTIONS: Choices<'motion'> = [
  ['none', 'None'],
  ['stars', 'Stars'],
  ['snow', 'Snow'],
  ['rain', 'Rain'],
  ['mist', 'Mist'],
];
const COLORS: [keyof OwnTheme['colors'], string][] = [
  ['background', 'Background'],
  ['sidebar', 'Sidebar'],
  ['text', 'Text'],
  ['accent', 'Accent'],
  ['message', 'Your messages'],
];

const TABS = [
  { id: 'adjust', label: 'Adjust' },
  { id: 'ask', label: 'Ask the theme maker' },
] as const;

/** Which sections are open, for as long as the app runs. */
const openSections = new Set(['Colors', 'Picture']);

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  const [open, setOpen] = useState(() => openSections.has(title));
  const toggle = () => {
    if (open) openSections.delete(title);
    else openSections.add(title);
    setOpen(!open);
  };
  return (
    <section className="border-b" style={{ borderColor: 'var(--ln)' }}>
      <h3>
        <button
          type="button"
          aria-expanded={open}
          onClick={toggle}
          className="flex h-10 w-full items-center justify-between px-4 text-[13px] font-[550] hover:bg-[var(--hv)]"
        >
          {title}
          <ChevronDown
            size={14}
            strokeWidth={1.7}
            className="transition-transform"
            style={{ color: 'var(--mu)', transform: open ? 'rotate(180deg)' : 'none' }}
          />
        </button>
      </h3>
      <Collapse open={open} className="px-4">
        <div className="space-y-3 pt-1 pb-4">{children}</div>
      </Collapse>
    </section>
  );
}

function Note({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-[8px] px-2.5 py-2 text-[12px]" style={{ backgroundColor: 'var(--me)', color: 'var(--mu)' }}>
      {children}
    </p>
  );
}

function Options<K extends keyof OwnTheme>({
  label,
  hidden = false,
  choices,
  value,
  onChoose,
}: {
  label: string;
  /** The title of the section already says it. */
  hidden?: boolean;
  choices: Choices<K>;
  value: OwnTheme[K];
  onChoose: (value: OwnTheme[K]) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      {!hidden && (
        <div className="mb-1.5 text-[12px]" style={{ color: 'var(--mu)' }}>
          {label}
        </div>
      )}
      <div className={`grid gap-1 ${choices.length === 4 ? 'grid-cols-4' : choices.length === 2 ? 'grid-cols-2' : 'grid-cols-3'}`}>
        {choices.map(([id, name]) => (
          <button
            key={String(id)}
            type="button"
            aria-pressed={value === id}
            onClick={() => onChoose(id)}
            className="h-8 cursor-pointer rounded-[8px] text-[12px] hover:bg-[var(--hv)] aria-pressed:font-[550]"
            style={{ boxShadow: value === id ? 'inset 0 0 0 2px var(--ac-fg)' : 'inset 0 0 0 1px var(--l2)' }}
          >
            {name}
          </button>
        ))}
      </div>
    </div>
  );
}

function FileButton({ children, onFile }: { children: React.ReactNode; onFile: (file: File) => void }) {
  const ref = useRef<HTMLInputElement>(null);
  return (
    <>
      <Button onClick={() => ref.current?.click()}>{children}</Button>
      <input
        ref={ref}
        type="file"
        accept="image/*"
        hidden
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) onFile(file);
        }}
      />
    </>
  );
}

function LeftOut({ style }: { style: string }) {
  const { leftOut } = useMemo(() => readStyle(style), [style]);
  if (leftOut.length === 0) return null;
  return (
    <div className="text-[12px]" style={{ color: 'var(--mu)' }}>
      <p className="font-[550]" style={{ color: 'var(--ink)' }}>
        {leftOut.length === 1 ? '1 line is left out' : `${leftOut.length} lines are left out`}
      </p>
      <ul className="mt-1 space-y-1">
        {leftOut.slice(0, 8).map(({ line, text, reason }, i) => (
          <li key={i} className="break-words">
            Line {line}: <code className="font-mono" style={{ color: 'var(--ink)' }}>{text}</code> {reason}
          </li>
        ))}
      </ul>
    </div>
  );
}

/** Works also without colors that differ, because it says the parts by name. */
function HardToRead({ theme }: { theme: OwnTheme }) {
  const parts = useMemo(() => findHardToRead(theme), [theme]);
  if (parts.length === 0) return null;
  return (
    <p className="flex gap-2 text-[12px]" style={{ color: 'var(--am)' }}>
      <TriangleAlert size={14} strokeWidth={1.7} className="mt-0.5 shrink-0" />
      Text is hard to read in: {parts.join(', ')}
    </p>
  );
}

function StyleSection({ theme, stylesOn, onStylesOn }: { theme: OwnTheme; stylesOn: boolean; onStylesOn: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const addPart = (part: string) => {
    const style = `${theme.style.trim()}\n\n${part} {\n  \n}`.trim();
    if (style.length > MAX_STYLE_LENGTH) return;
    changeDraft({ style }, `add ${part}`);
    requestAnimationFrame(() => {
      ref.current?.focus();
      ref.current?.setSelectionRange(style.length - 2, style.length - 2);
    });
  };
  return (
    <Section title="Custom style">
      <Note>
        CSS for the parts of the window. Colors, gradients, borders, corners, shadows, padding and letters are allowed.
      </Note>
      {!stylesOn && (
        <div className="flex items-center justify-between gap-3 text-[12px]">
          <span>Custom styles are turned off</span>
          <Button size="sm" onClick={onStylesOn}>
            Turn on
          </Button>
        </div>
      )}
      <div className="flex flex-wrap gap-1">
        {STYLE_PARTS.map((part) => (
          <button
            key={part}
            type="button"
            onClick={() => addPart(part)}
            className="h-7 cursor-pointer rounded-[6px] px-2 font-mono text-[12px] hover:bg-[var(--hv)]"
            style={{ boxShadow: 'inset 0 0 0 1px var(--l2)' }}
          >
            {part}
          </button>
        ))}
      </div>
      <textarea
        ref={ref}
        aria-label="Custom style"
        value={theme.style}
        maxLength={MAX_STYLE_LENGTH}
        spellCheck={false}
        placeholder={'message-box {\n  border: 2px solid gold;\n}'}
        onChange={(e) => changeDraft({ style: e.target.value })}
        className="no-ligatures kumpanya-grow block min-h-[160px] w-full rounded-[8px] border bg-transparent px-2.5 py-2 font-mono text-[12px] leading-[1.55] outline-none placeholder:text-[var(--fa)] focus:border-[var(--ac-fg)]"
        style={{ borderColor: 'var(--l2)' }}
      />
      <div aria-live="polite" className="space-y-2">
        <HardToRead theme={theme} />
        <LeftOut style={theme.style} />
      </div>
    </Section>
  );
}

function Settings({ theme, stylesOn, onStylesOn, onScreen }: {
  theme: OwnTheme;
  stylesOn: boolean;
  onStylesOn: () => void;
  onScreen: (screen: SampleScreen) => void;
}) {
  const [fileError, setFileError] = useState<string | null>(null);
  const edgeRef = useRef<HTMLInputElement>(null);

  const withFile = async (work: Promise<Partial<OwnTheme>>) => {
    setFileError(null);
    try {
      changeDraft(await work);
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Could not open the picture');
    }
  };
  const choosePicture = (file: File) => void withFile(readPictureFile(file).then((picture) => ({ picture })));

  const strength = (key: 'strength' | 'chatStrength', label: string, screen: SampleScreen) => (
    <label className="flex h-8 items-center justify-between gap-3">
      {label}
      <Slider
        min={0}
        max={100}
        value={theme[key]}
        onFocus={() => onScreen(screen)}
        onPointerDown={() => onScreen(screen)}
        onChange={(value) => changeDraft({ [key]: value })}
        className="w-[150px]"
      />
    </label>
  );

  return (
    <>
      {fileError && (
        <p role="alert" className="px-4 py-2 text-[12px]" style={{ color: 'var(--rd)' }}>
          {fileError}
        </p>
      )}
      <Section title="Colors">
        <div>
          {COLORS.map(([key, label]) => (
            <div key={key} className="flex h-9 items-center justify-between">
              {label}
              <ColorPicker
                label={label}
                value={theme.colors[key]}
                onChange={(color) => changeDraft({ colors: { ...theme.colors, [key]: color } }, `color ${key}`)}
                className="flex h-7 items-center gap-2 rounded-[6px] px-2 font-mono text-[12px] hover:bg-[var(--hv)]"
                style={{ boxShadow: 'inset 0 0 0 1px var(--l2)' }}
              >
                <span
                  className="h-4 w-4 rounded-[4px]"
                  style={{ backgroundColor: theme.colors[key], boxShadow: 'inset 0 0 0 1px var(--l2)' }}
                />
                {theme.colors[key]}
              </ColorPicker>
            </div>
          ))}
        </div>
        {isTextWeak(theme) && (
          <Note>This text color is hard to read on the background, so the window uses a stronger shade of it.</Note>
        )}
      </Section>

      <Section title="Picture">
        {theme.picture ? (
          <>
            <PicturePlace
              picture={theme.picture}
              focus={theme.focus}
              zoom={theme.zoom}
              onChange={(focus) => {
                onScreen('new');
                changeDraft({ focus });
              }}
            />
            <Note>A picture rarely has the shape of the window. The bright part is what shows. Drag it, or zoom in first.</Note>
            <div>
              <label className="flex h-8 items-center justify-between gap-3">
                Zoom
                <Slider
                  min={100}
                  max={MAX_ZOOM}
                  value={theme.zoom}
                  onFocus={() => onScreen('new')}
                  onChange={(zoom) => changeDraft({ zoom })}
                  className="w-[150px]"
                />
              </label>
              {strength('strength', 'On a new task', 'new')}
              {strength('chatStrength', 'In a chat', 'chat')}
            </div>
            <div className="flex gap-2">
              <FileButton onFile={choosePicture}>Change…</FileButton>
              <Button onClick={() => changeDraft({ picture: null })}>Remove</Button>
            </div>
          </>
        ) : (
          <FileButton onFile={choosePicture}>
            <ImagePlus size={14} strokeWidth={1.7} />
            <span>Add a picture…</span>
          </FileButton>
        )}
      </Section>

      <Section title="Message box">
        <Options<'edge'>
          label="Edge on top"
          choices={EDGES}
          value={theme.edge}
          onChoose={(edge) => {
            if (edge === 'own') edgeRef.current?.click();
            else changeDraft({ edge });
          }}
        />
        <input
          ref={edgeRef}
          type="file"
          accept="image/*"
          hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void withFile(readEdgeFile(file).then((edgePicture) => ({ edgePicture, edge: 'own' })));
          }}
        />
        <Options<'frame'> label="Frame" choices={FRAMES} value={theme.frame} onChoose={(frame) => changeDraft({ frame })} />
        <Options<'surface'>
          label="Surface"
          choices={SURFACES}
          value={theme.surface}
          onChoose={(surface) => changeDraft({ surface })}
        />
      </Section>

      <Section title="Your messages">
        <Options<'bubble'>
          label="Your messages"
          hidden
          choices={BUBBLES}
          value={theme.bubble}
          onChoose={(bubble) => {
            onScreen('chat');
            changeDraft({ bubble });
          }}
        />
      </Section>

      <Section title="Corners and letters">
        <Options<'corners'> label="Corners" choices={CORNERS} value={theme.corners} onChoose={(corners) => changeDraft({ corners })} />
        <Options<'font'> label="Letters" choices={FONTS} value={theme.font} onChoose={(font) => changeDraft({ font })} />
      </Section>

      <Section title="Buttons and code">
        <Options<'buttons'> label="Main button" choices={FILLS} value={theme.buttons} onChoose={(buttons) => changeDraft({ buttons })} />
        <Options<'code'>
          label="Code blocks"
          choices={FILLS}
          value={theme.code}
          onChoose={(code) => {
            onScreen('chat');
            changeDraft({ code });
          }}
        />
      </Section>

      <Section title="Motion">
        <Options<'motion'> label="Motion" hidden choices={MOTIONS} value={theme.motion} onChoose={(motion) => changeDraft({ motion })} />
      </Section>

      <StyleSection theme={theme} stylesOn={stylesOn} onStylesOn={onStylesOn} />
    </>
  );
}

/** What somebody should know before a theme from a file stays. */
function Incoming({ theme }: { theme: OwnTheme }) {
  const { rules, leftOut } = useMemo(() => readStyle(theme.style), [theme.style]);
  const [showsStyle, setShowsStyle] = useState(false);
  return (
    <div className="space-y-3 p-4">
      <p style={{ color: 'var(--mu)' }}>The window shows how this theme looks. It stays only when you add it.</p>
      {rules.length > 0 && (
        <>
          <div className="flex gap-2 rounded-[8px] px-3 py-2.5" style={{ backgroundColor: 'var(--am-tint)' }}>
            <TriangleAlert size={16} strokeWidth={1.7} className="mt-0.5 shrink-0" style={{ color: 'var(--am)' }} />
            <div>
              <p className="font-[550]">This theme has a custom style</p>
              <p className="mt-1 text-[12px]" style={{ color: 'var(--mu)' }}>
                It changes how parts of the window look. It cannot load files, hide or move anything.
                {leftOut.length > 0 && ` ${leftOut.length === 1 ? '1 line was' : `${leftOut.length} lines were`} left out.`}
              </p>
            </div>
          </div>
          <HardToRead theme={theme} />
          <Button size="sm" aria-expanded={showsStyle} onClick={() => setShowsStyle(!showsStyle)}>
            {showsStyle ? 'Hide the style' : 'Show the style'}
          </Button>
          {showsStyle && (
            <>
              <pre
                className="no-ligatures max-h-[320px] overflow-auto rounded-[8px] px-2.5 py-2 font-mono text-[12px] leading-[1.55] whitespace-pre-wrap"
                style={{ backgroundColor: 'var(--me)' }}
              >
                {theme.style}
              </pre>
              <LeftOut style={theme.style} />
            </>
          )}
        </>
      )}
    </div>
  );
}

/** A theme on the whole window, with a panel to change it or, for one from a file, to keep it. */
export function ThemeEditor({
  draft,
  client,
  clis,
  defaultProvider,
  stylesOn,
  onStylesOn,
  onSave,
}: {
  draft: ThemeDraft;
  client: DaemonClient | null;
  clis: DetectedCli[];
  defaultProvider: ProviderId;
  stylesOn: boolean;
  onStylesOn: () => void;
  onSave: (theme: OwnTheme) => Promise<void>;
}) {
  const { theme, kind, tab } = draft;
  const isAsking = kind !== 'import' && tab === 'ask';
  const [screen, setScreen] = useState<SampleScreen>(kind === 'import' ? 'chat' : 'new');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useLayoutEffect(() => previewTheme(theme), [theme]);
  useLayoutEffect(() => {
    document.documentElement.dataset.peek = screen;
  }, [screen]);
  useEffect(
    () => () => {
      previewTheme(null);
      delete document.documentElement.dataset.peek;
    },
    [],
  );

  const finished = (): OwnTheme => ({
    ...theme,
    name: theme.name.trim() || 'My theme',
    mode: isDark(theme.colors.background) ? 'dark' : 'light',
  });
  const save = async (patch: Partial<OwnTheme> = {}) => {
    stopThemeMaker(client, false);
    setSaving(true);
    setError(null);
    try {
      await onSave({ ...finished(), ...patch });
      closeDraft();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The theme could not be saved');
      setSaving(false);
    }
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    const typing = e.target instanceof HTMLTextAreaElement || (e.target instanceof HTMLInputElement && e.target.type === 'text');
    if (typing || kind === 'import' || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    const key = e.key.toLowerCase();
    if (key !== 'z' && key !== 'y') return;
    e.preventDefault();
    if (key === 'y' || e.shiftKey) redoDraft();
    else undoDraft();
  };

  const hasStyle = kind === 'import' && readStyle(theme.style).rules.length > 0;
  return (
    <div className="flex min-h-0 flex-1">
      <ThemeSample screen={screen} onScreen={setScreen} />
      <section
        data-plain=""
        data-theme={isDark(theme.colors.background) ? 'dark' : 'light'}
        aria-label={kind === 'import' ? 'Theme from a file' : 'Theme editor'}
        onKeyDown={onKeyDown}
        className="flex w-[344px] shrink-0 flex-col border-l text-[13px]"
        style={{ backgroundColor: 'var(--bg)', borderColor: 'var(--ln)' }}
      >
        <div className="flex h-12 shrink-0 items-center gap-1 border-b pr-3 pl-4" style={{ borderColor: 'var(--ln)' }}>
          {kind === 'import' ? (
            <h2 className="truncate text-[14px] font-[550]">Add “{theme.name}”?</h2>
          ) : (
            <>
              <input
                type="text"
                aria-label="Name"
                value={theme.name}
                maxLength={40}
                onChange={(e) => changeDraft({ name: e.target.value })}
                className="-ml-1.5 h-8 min-w-0 flex-1 rounded-[6px] bg-transparent px-1.5 text-[14px] font-[550] outline-none hover:bg-[var(--hv)] focus:bg-[var(--hv)]"
              />
              <IconButton aria-label="Undo" title="Undo (Ctrl+Z)" disabled={draft.past.length === 0} onClick={undoDraft} className="disabled:opacity-35">
                <Undo2 size={16} strokeWidth={1.7} />
              </IconButton>
              <IconButton aria-label="Redo" title="Redo (Ctrl+Y)" disabled={draft.future.length === 0} onClick={redoDraft} className="disabled:opacity-35">
                <Redo2 size={16} strokeWidth={1.7} />
              </IconButton>
            </>
          )}
        </div>

        {kind !== 'import' && (
          <div role="tablist" aria-label="How to change the theme" className="flex shrink-0 gap-1 border-b px-3 py-2" style={{ borderColor: 'var(--ln)' }}>
            {TABS.map(({ id, label }) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setDraftTab(id)}
                className="h-7 flex-1 cursor-pointer rounded-[8px] text-[13px] font-medium text-[var(--mu)] hover:bg-[var(--hv)] aria-selected:bg-[var(--sl)] aria-selected:text-[var(--ink)]"
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {isAsking && <ThemeMaker draft={draft} client={client} clis={clis} defaultProvider={defaultProvider} />}
        <div hidden={isAsking} className="min-h-0 flex-1 overflow-y-auto">
          {kind === 'import' ? (
            <Incoming theme={theme} />
          ) : (
            <Settings theme={theme} stylesOn={stylesOn} onStylesOn={onStylesOn} onScreen={setScreen} />
          )}
        </div>

        {error && (
          <p role="alert" className="shrink-0 px-4 py-2 text-[12px]" style={{ color: 'var(--rd)' }}>
            {error}
          </p>
        )}
        <div className="flex min-h-[56px] shrink-0 flex-wrap items-center gap-2 border-t px-3 py-3" style={{ borderColor: 'var(--ln)' }}>
          <Button disabled={saving} onClick={() => {
              stopThemeMaker(client, false);
              closeDraft();
            }}
          >
            Cancel
          </Button>
          {kind !== 'import' && <Button onClick={() => exportTheme(finished())}>Export…</Button>}
          {hasStyle && (
            <Button disabled={saving} onClick={() => void save({ style: '' })}>
              Add without style
            </Button>
          )}
          <Button variant="primary" disabled={saving} className="ml-auto" onClick={() => void save()}>
            {kind === 'import' ? 'Add and use' : 'Save theme'}
          </Button>
        </div>
      </section>
    </div>
  );
}

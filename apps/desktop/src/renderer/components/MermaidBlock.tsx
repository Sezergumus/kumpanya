import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Code, Maximize2, Workflow, X } from 'lucide-react';
import { CodeBlock, CopyButton } from './CodeBlock';
import { IconButton } from './Button';

const MIN_SCALE = 0.65;

let nextId = 0;
/** Mermaid keeps its settings in one place, so diagrams are drawn one by one. */
let queue: Promise<unknown> = Promise.resolve();

/** Mermaid only calculates with plain colors, while the theme also mixes some. */
function readColor(name: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const probe = document.body.appendChild(document.createElement('span'));
  probe.style.color = `var(${name})`;
  probe.style.backgroundColor = 'var(--bg)';
  const { color, backgroundColor } = getComputedStyle(probe);
  probe.remove();
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  // Some colors are see-through, so they need the background below them.
  context.fillStyle = backgroundColor;
  context.fillRect(0, 0, 1, 1);
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((part) => (part ?? 0).toString(16).padStart(2, '0')).join('')}`;
}

async function draw(code: string): Promise<string> {
  // Large, so it is only loaded for the first diagram.
  const { default: mermaid } = await import('mermaid');
  const [ink, muted, line, fill, back] = ['--ink', '--mu', '--l2', '--me', '--bg'].map(readColor);
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    fontFamily: getComputedStyle(document.body).fontFamily,
    theme: 'base',
    flowchart: { rankSpacing: 42, nodeSpacing: 36 },
    themeVariables: {
      darkMode: document.documentElement.dataset.theme === 'dark',
      background: back,
      primaryColor: fill,
      primaryTextColor: ink,
      primaryBorderColor: line,
      secondaryColor: fill,
      tertiaryColor: back,
      lineColor: muted,
      textColor: ink,
      noteBkgColor: fill,
      noteTextColor: ink,
      noteBorderColor: line,
      edgeLabelBackground: back,
      fontSize: '14px',
    },
  });
  nextId += 1;
  const { svg } = await mermaid.render(`kumpanya-diagram-${nextId}`, code);
  // Wide diagrams scroll before their text gets too small to read.
  const width = Number(/viewBox="[-\d.]+ [-\d.]+ ([\d.]+)/.exec(svg)?.[1] ?? 0);
  return svg.replace(/style="/, `style="min-width: ${Math.round(width * MIN_SCALE)}px; `);
}

function useThemeVersion(): number {
  const [version, setVersion] = useState(0);
  useEffect(() => {
    const observer = new MutationObserver(() => setVersion((v) => v + 1));
    observer.observe(document.documentElement, { attributeFilter: ['data-theme', 'data-look'] });
    return () => observer.disconnect();
  }, []);
  return version;
}

/** A diagram drawn from its Mermaid text. Shows the text when it cannot be drawn. */
export function MermaidBlock({ code }: { code: string }) {
  const [svg, setSvg] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [showCode, setShowCode] = useState(false);
  const [enlarged, setEnlarged] = useState(false);
  const theme = useThemeVersion();

  useEffect(() => {
    let active = true;
    const drawn = queue.then(() => (active ? draw(code) : null));
    queue = drawn.catch(() => {});
    drawn.then(
      (result) => {
        if (!active || result === null) return;
        setSvg(result);
        setFailed(false);
      },
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [code, theme]);

  useEffect(() => {
    if (!enlarged) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setEnlarged(false);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [enlarged]);

  if (failed && !showCode) {
    return (
      <p className="my-3 flex items-center gap-2 text-[13px]" style={{ color: 'var(--mu)' }}>
        <Workflow size={14} strokeWidth={1.7} className="shrink-0" />
        <span>This diagram could not be drawn.</span>
        <button
          type="button"
          onClick={() => setShowCode(true)}
          className="underline underline-offset-[3px] hover:text-[var(--ink)]"
        >
          Show source
        </button>
      </p>
    );
  }
  if (showCode) {
    return (
      <CodeBlock
        language="mermaid"
        code={code}
        actions={
          !failed && (
            <IconButton size="sm" title="Show diagram" aria-label="Show diagram" onClick={() => setShowCode(false)}>
              <Workflow size={14} strokeWidth={1.7} />
            </IconButton>
          )
        }
      />
    );
  }
  return (
    <figure
      aria-label="Diagram"
      className="group/diagram relative my-5"
    >
      <div
        className="absolute -top-3 right-0 z-[1] flex items-center gap-0.5 rounded-[8px] px-1 py-0.5 opacity-0 transition-opacity duration-150 group-focus-within/diagram:opacity-100 group-hover/diagram:opacity-100"
        style={{ backgroundColor: 'var(--me)', color: 'var(--mu)' }}
      >
        <IconButton size="sm" title="Show source" aria-label="Show source" onClick={() => setShowCode(true)}>
          <Code size={14} strokeWidth={1.7} />
        </IconButton>
        <IconButton size="sm" title="Enlarge" aria-label="Enlarge diagram" onClick={() => setEnlarged(true)}>
          <Maximize2 size={12} strokeWidth={1.7} />
        </IconButton>
        <CopyButton text={code} />
      </div>
      {/* Mermaid cleans what it draws: no scripts, no links that run code. */}
      <div
        className="kumpanya-diagram min-h-[80px] overflow-x-auto py-3"
        dangerouslySetInnerHTML={{ __html: svg ?? '' }}
      />
      {enlarged &&
        svg &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Diagram"
            className="fixed inset-0 z-[90] flex p-6"
            style={{ backgroundColor: 'var(--in)' }}
          >
            <div
              className="kumpanya-diagram-large min-h-0 min-w-0 flex-1"
              dangerouslySetInnerHTML={{ __html: svg }}
            />
            <IconButton
              autoFocus
              title="Close"
              aria-label="Close diagram"
              onClick={() => setEnlarged(false)}
              className="absolute top-12 right-4"
            >
              <X size={16} strokeWidth={1.7} />
            </IconButton>
          </div>,
          document.body,
        )}
    </figure>
  );
}

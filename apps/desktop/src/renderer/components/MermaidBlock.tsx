import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Code, Maximize2, Workflow, X } from 'lucide-react';
import { CodeBlock, CopyButton } from './CodeBlock';
import { IconButton } from './Button';

let nextId = 0;
/** Mermaid keeps its settings in one place, so diagrams are drawn one by one. */
let queue: Promise<unknown> = Promise.resolve();

/** Mermaid only calculates with plain colors, while the theme also mixes some. */
function readColor(name: string): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 1;
  const probe = document.body.appendChild(document.createElement('span'));
  probe.style.color = `var(${name})`;
  const color = getComputedStyle(probe).color;
  probe.remove();
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return `#${[r, g, b].map((part) => (part ?? 0).toString(16).padStart(2, '0')).join('')}`;
}

async function draw(code: string): Promise<string> {
  // Large, so it is only loaded for the first diagram.
  const { default: mermaid } = await import('mermaid');
  const [ink, muted, line, panel, back, soft] = ['--ink', '--mu', '--l2', '--pn', '--in', '--sl'].map(readColor);
  mermaid.initialize({
    startOnLoad: false,
    securityLevel: 'strict',
    suppressErrorRendering: true,
    fontFamily: getComputedStyle(document.body).fontFamily,
    theme: 'base',
    themeVariables: {
      darkMode: document.documentElement.dataset.theme === 'dark',
      background: back,
      primaryColor: panel,
      primaryTextColor: ink,
      primaryBorderColor: muted,
      secondaryColor: soft,
      tertiaryColor: back,
      lineColor: muted,
      textColor: ink,
      noteBkgColor: soft,
      noteTextColor: ink,
      noteBorderColor: line,
      edgeLabelBackground: back,
      fontSize: '14px',
    },
  });
  nextId += 1;
  return (await mermaid.render(`kumpanya-diagram-${nextId}`, code)).svg;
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

  if (failed || showCode) {
    return (
      <CodeBlock
        language={failed ? 'mermaid, could not be drawn' : 'mermaid'}
        code={code}
        actions={
          !failed && (
            <IconButton size="sm" title="Show diagram" aria-label="Show diagram" onClick={() => setShowCode(false)}>
              <Workflow size={13} strokeWidth={1.6} />
            </IconButton>
          )
        }
      />
    );
  }
  return (
    <figure
      className="my-3 overflow-hidden rounded-[8px] border"
      style={{ backgroundColor: 'var(--in)', borderColor: 'var(--border)' }}
    >
      <div
        className="flex h-8 items-center gap-0.5 border-b pr-1.5 pl-3 text-[12px]"
        style={{ borderColor: 'var(--border-subtle)', color: 'var(--text-muted)' }}
      >
        <span className="flex-1">Diagram</span>
        <IconButton size="sm" title="Show source" aria-label="Show source" onClick={() => setShowCode(true)}>
          <Code size={13} strokeWidth={1.6} />
        </IconButton>
        <IconButton size="sm" title="Enlarge" aria-label="Enlarge diagram" onClick={() => setEnlarged(true)}>
          <Maximize2 size={12.5} strokeWidth={1.6} />
        </IconButton>
        <CopyButton text={code} />
      </div>
      {/* Mermaid cleans what it draws: no scripts, no links that run code. */}
      <div
        className="kumpanya-diagram min-h-[80px] overflow-x-auto p-4"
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

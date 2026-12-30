import React, { useState } from 'react';
import type { Sheet } from '@kumpanya/protocol';

const ROWS_PER_GROUP = 100;
const ROW_HEIGHT = 26;

/** Paper stays white in every theme, because the colors in a document are chosen for it. */
const PAGE_CSS = `
  html { background: #fff; color: #1a1a1a; }
  body { max-width: 720px; margin: 0 auto; padding: 36px 32px 60px; font: 15px/1.55 Calibri, "Segoe UI", system-ui, sans-serif; overflow-wrap: anywhere; }
  h1, h2, h3, h4, h5, h6 { line-height: 1.25; margin: 1.1em 0 0.4em; }
  h1 { font-size: 1.75em; } h2 { font-size: 1.4em; } h3 { font-size: 1.17em; } h4, h5, h6 { font-size: 1em; }
  p { margin: 0 0 0.6em; }
  .item { margin-bottom: 0.25em; }
  .sign { display: inline-block; min-width: 1.4em; margin-left: -1.4em; padding-right: 0.35em; box-sizing: border-box; }
  img { max-width: 100%; height: auto; }
  table { border-collapse: collapse; margin: 0 0 1em; max-width: 100%; }
  td { border: 1px solid #c9c9c9; padding: 5px 9px; vertical-align: top; }
  td p:last-child { margin-bottom: 0; }`;

export function WordView({ title, html }: { title: string; html: string }) {
  return (
    <iframe
      title={title}
      sandbox=""
      srcDoc={`<!doctype html><meta charset="utf-8"><style>${PAGE_CSS}</style>${html}`}
      className="min-h-0 w-full flex-1 border-0 bg-white"
    />
  );
}

function columnName(index: number): string {
  const letter = String.fromCharCode(65 + (index % 26));
  return index < 26 ? letter : columnName(Math.floor(index / 26) - 1) + letter;
}

const isNumber = (text: string) => /^-?[\d.,]+%?$/.test(text);

export function SheetsView({ sheets }: { sheets: readonly Sheet[] }) {
  const [selected, setSelected] = useState(0);
  const at = Math.min(selected, sheets.length - 1);
  const sheet = sheets[at];
  const columns = Math.max(0, ...(sheet?.rows.map((row) => row.length) ?? []));
  const groups: string[][][] = [];
  for (let i = 0; sheet && i < sheet.rows.length; i += ROWS_PER_GROUP) {
    groups.push(sheet.rows.slice(i, i + ROWS_PER_GROUP));
  }
  // Fixed widths, so that rows out of sight can be skipped without the columns moving.
  const widths = Array.from({ length: columns }, (_, c) => {
    const longest = Math.max(4, ...sheet!.rows.map((row) => row[c]?.length ?? 0));
    return Math.min(280, longest * 7.5 + 22);
  });
  const grid = { gridTemplateColumns: `48px ${widths.map((w) => `${w}px`).join(' ')}` };
  const line = { borderColor: 'var(--ln)' };

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 overflow-auto text-[13px]" style={{ color: 'var(--ink)' }}>
        {columns === 0 ? (
          <p className="p-5" style={{ color: 'var(--mu)' }}>
            This sheet is empty.
          </p>
        ) : (
          <div role="table" className="w-max min-w-full">
            <div
              role="row"
              className="sticky top-0 z-10 grid text-center text-[12px]"
              style={{ ...grid, backgroundColor: 'var(--pn)', color: 'var(--mu)' }}
            >
              <span className="sticky left-0 border-r border-b" style={{ ...line, backgroundColor: 'var(--pn)' }} />
              {widths.map((_, c) => (
                <span key={c} role="columnheader" className="border-r border-b leading-[24px]" style={line}>
                  {columnName(c)}
                </span>
              ))}
            </div>
            {groups.map((rows, g) => (
              <div
                key={`${at}:${g}`}
                role="rowgroup"
                style={{
                  contentVisibility: 'auto',
                  containIntrinsicSize: `auto ${rows.length * ROW_HEIGHT}px`,
                }}
              >
                {rows.map((row, r) => (
                  <div role="row" key={r} className="grid" style={{ ...grid, height: ROW_HEIGHT }}>
                    <span
                      className="sticky left-0 border-r border-b text-center text-[12px] leading-[25px] tabular-nums"
                      style={{ ...line, backgroundColor: 'var(--pn)', color: 'var(--mu)' }}
                    >
                      {g * ROWS_PER_GROUP + r + 1}
                    </span>
                    {widths.map((_, c) => {
                      const text = row[c] ?? '';
                      return (
                        <span
                          key={c}
                          role="cell"
                          title={text.length > 30 ? text : undefined}
                          className={`truncate border-r border-b px-2 leading-[25px] ${isNumber(text) ? 'text-right tabular-nums' : ''}`}
                          style={line}
                        >
                          {text}
                        </span>
                      );
                    })}
                  </div>
                ))}
              </div>
            ))}
          </div>
        )}
      </div>
      {sheet?.isCut && (
        <p className="shrink-0 border-t px-4 py-2 text-[12.5px]" style={{ ...line, color: 'var(--mu)' }}>
          Only the start of this table is shown.
        </p>
      )}
      {sheets.length > 1 && (
        <div className="flex shrink-0 gap-1 overflow-x-auto border-t px-2 py-1.5" style={line}>
          {sheets.map((s, i) => (
            <button
              key={i}
              type="button"
              aria-pressed={i === at}
              onClick={() => setSelected(i)}
              className={`h-[28px] shrink-0 rounded-[7px] px-2.5 text-[13px] transition-colors ${
                i === at ? 'bg-[var(--sl)] text-[var(--ink)]' : 'text-[var(--mu)] hover:bg-[var(--hv)]'
              }`}
            >
              {s.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

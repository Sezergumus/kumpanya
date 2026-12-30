import React, { useMemo } from 'react';
import { MarkdownProse } from '../lib/markdown';
import { CodeBlock } from './CodeBlock';
import { DataTable } from './DataTable';

type Text = string | string[];

interface Output {
  output_type: string;
  text?: Text;
  data?: Record<string, unknown>;
  traceback?: string[];
}

interface Cell {
  cell_type: string;
  source?: Text;
  execution_count?: number | null;
  outputs?: Output[];
}

interface Notebook {
  cells: Cell[];
  metadata?: { language_info?: { name?: string }; kernelspec?: { language?: string } };
}

const join = (text: unknown): string =>
  Array.isArray(text) ? text.join('') : typeof text === 'string' ? text : '';
// eslint-disable-next-line no-control-regex
const withoutColors = (text: string) => text.replace(/\u001b\[[\d;]*[A-Za-z]/g, '');

function parse(text: string): Notebook | null {
  try {
    const notebook = JSON.parse(text) as Notebook;
    return Array.isArray(notebook.cells) ? notebook : null;
  } catch {
    return null;
  }
}

/** Rows of the first table in HTML, which is how data frames are printed. Parsing runs nothing. */
function readTable(html: string): string[][] | null {
  const table = new DOMParser().parseFromString(html, 'text/html').querySelector('table');
  if (!table) return null;
  return [...table.rows].map((row) => [...row.cells].map((cell) => cell.textContent.trim()));
}

/** A Jupyter notebook with the results that were saved in it. */
export function NotebookView({ text }: { text: string }) {
  const notebook = useMemo(() => parse(text), [text]);
  if (!notebook) {
    return (
      <p className="p-5 text-[13px]" style={{ color: 'var(--mu)' }}>
        This notebook is damaged. Show its source to see what is in it.
      </p>
    );
  }
  const language =
    notebook.metadata?.language_info?.name ?? notebook.metadata?.kernelspec?.language ?? 'python';
  return (
    <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5" style={{ color: 'var(--ink)' }}>
      <div className="mx-auto max-w-[760px]">
        {notebook.cells.map((cell, i) => (
          <section key={i} className="mb-4">
            {cell.cell_type === 'markdown' ? (
              <MarkdownProse content={join(cell.source)} />
            ) : (
              <>
                <CodeBlock
                  language={
                    cell.cell_type === 'code'
                      ? `${language}${cell.execution_count ? ` [${cell.execution_count}]` : ''}`
                      : 'text'
                  }
                  code={join(cell.source)}
                />
                {cell.outputs?.map((output, o) => <OutputView key={o} output={output} />)}
              </>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

function OutputView({ output }: { output: Output }) {
  const data = output.data ?? {};
  for (const type of ['image/png', 'image/jpeg']) {
    const picture = join(data[type]).replace(/\s/g, '');
    if (picture) return <img alt="Result" src={`data:${type};base64,${picture}`} className="my-2 max-w-full bg-white" />;
  }
  const svg = join(data['image/svg+xml']);
  if (svg) {
    const source = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    return <img alt="Result" src={source} className="my-2 max-w-full bg-white" />;
  }
  const rows = readTable(join(data['text/html']));
  if (rows?.length) return <DataTable head={rows[0]!} rows={rows.slice(1)} text={rows} />;
  const markdown = join(data['text/markdown']);
  if (markdown) return <MarkdownProse content={markdown} />;

  const isError = output.output_type === 'error';
  const text = withoutColors(isError ? (output.traceback ?? []).join('\n') : join(output.text) || join(data['text/plain']));
  if (!text.trim()) return null;
  return (
    <pre
      className="no-ligatures my-2 max-h-[420px] overflow-auto border-l-2 py-1 pl-3.5 font-mono text-[12.5px] leading-[1.5]"
      style={{
        borderColor: isError ? 'var(--rd)' : 'var(--l2)',
        color: isError ? 'var(--rd)' : 'var(--ink)',
      }}
    >
      {text}
    </pre>
  );
}

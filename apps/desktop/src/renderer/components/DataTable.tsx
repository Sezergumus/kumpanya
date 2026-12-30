import React from 'react';
import { CopyButton } from './CodeBlock';

/** A table inside a text. Copying it gives rows that can be pasted into a spreadsheet. */
export function DataTable({
  head,
  rows,
  text,
  align = [],
}: {
  head: readonly React.ReactNode[];
  rows: readonly (readonly React.ReactNode[])[];
  /** What the cells say, head included. */
  text: readonly (readonly string[])[];
  align?: readonly ('left' | 'center' | 'right' | undefined)[];
}) {
  const copy = text.map((row) => row.map((cell) => cell.replace(/[\t\n]+/g, ' ')).join('\t')).join('\n');
  return (
    <div className="group/table my-3">
      <div className="overflow-x-auto">
        <table className="border-collapse text-[13.5px] leading-[1.5]">
          <thead>
            <tr>
              {head.map((cell, c) => (
                <th
                  key={c}
                  className="border-b py-1.5 pr-5 font-semibold"
                  style={{ borderColor: 'var(--border-strong)', textAlign: align[c] ?? 'left' }}
                >
                  {cell}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, r) => (
              <tr key={r}>
                {head.map((_, c) => (
                  <td
                    key={c}
                    className="border-b py-1.5 pr-5 align-top"
                    style={{ borderColor: 'var(--border-subtle)', textAlign: align[c] }}
                  >
                    {row[c]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {/* The row keeps its place, so nothing moves when it shows. */}
      <div className="-ml-1.5 h-[24px] pt-0.5 opacity-0 transition-opacity duration-150 group-focus-within/table:opacity-100 group-hover/table:opacity-100">
        <CopyButton text={copy} label="Copy table" />
      </div>
    </div>
  );
}

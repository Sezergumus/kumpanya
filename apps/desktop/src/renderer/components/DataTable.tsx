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
    <div className="group/table relative my-6">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-[14px] leading-[1.5]">
          <thead>
            <tr>
              {head.map((cell, c) => (
                <th
                  key={c}
                  className="border-b pr-5 pb-1.5 text-[13px] font-medium last:pr-0"
                  style={{ borderColor: 'var(--l2)', color: 'var(--mu)', textAlign: align[c] ?? 'left' }}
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
                    className="tabular-nums border-b py-2 pr-5 align-top last:pr-0"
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
      {/* In the space above the table, so nothing moves when it shows. */}
      <div className="absolute -top-[25px] right-0 opacity-0 transition-opacity duration-150 group-focus-within/table:opacity-100 group-hover/table:opacity-100">
        <CopyButton text={copy} label="Copy table" />
      </div>
    </div>
  );
}

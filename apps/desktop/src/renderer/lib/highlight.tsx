import React from 'react';

const TOKEN_RE =
  /('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*"|`(?:\\.|[^`\\])*`)|(\/\/.*$)|\b(import|from|export|interface|type|async|await|function|const|let|var|for|of|in|if|else|return|throw|new|as|try|catch|finally|switch|case|break|default|class|extends|implements|null|undefined|true|false)\b|\b(string|number|boolean|unknown|void|never|any|Promise|Record|Array|Readonly|Map|Set|Error|[A-Z][A-Za-z0-9_]*)\b|(\b[a-z_][A-Za-z0-9_]*)(?=\s*\(|\s*<[^>]+>\s*\()|\b(\d+(?:\.\d+)?)\b/g;

/** Safely tokenizes a line of code into React spans using draft syntax tokens. */
export function highlightCodeLine(line: string): React.ReactNode {
  if (!line) return ' ';
  const nodes: React.ReactNode[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;
  let key = 0;
  TOKEN_RE.lastIndex = 0;

  while ((match = TOKEN_RE.exec(line)) !== null) {
    if (match.index > lastIndex) {
      nodes.push(line.slice(lastIndex, match.index));
    }
    const text = match[0];
    let color: string | undefined;
    if (match[1]) color = 'var(--syn-str)';
    else if (match[2]) color = 'var(--fa)';
    else if (match[3]) color = 'var(--syn-kw)';
    else if (match[4]) color = 'var(--syn-ty)';
    else if (match[5]) color = 'var(--syn-fn)';
    else if (match[6]) color = 'var(--syn-nu)';

    if (color) {
      nodes.push(
        <span key={key++} style={{ color }}>
          {text}
        </span>,
      );
    } else {
      nodes.push(text);
    }
    lastIndex = match.index + text.length;
  }

  if (lastIndex < line.length) {
    nodes.push(line.slice(lastIndex));
  }
  return nodes;
}

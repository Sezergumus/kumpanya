import React from 'react';

const SCRIPT_WORDS =
  'import|from|export|interface|type|async|await|function|const|let|var|for|of|in|if|else|return|throw|new|as|try|catch|finally|switch|case|break|default|class|extends|implements|null|undefined|true|false';
const MORE_WORDS =
  'def|elif|pass|lambda|None|True|False|and|or|not|is|with|while|continue|yield|raise|except|global|del|self|fn|pub|impl|struct|enum|match|mut|use|mod|trait|func|package|defer|go|range|map|chan|nil|public|private|protected|static|final|void|using|namespace|override|this|super|do|then|fi|done|esac|echo|local|foreach|param|begin|end|require|module|select|insert|update|delete|create|table|where|join|left|inner|on|group|order|by|limit|set|values|into|alter|drop|primary|key';

/** Languages by how they are read. Others stay plain, wrong colors are worse than none. */
const SCRIPT_RE = /^(js|jsx|ts|tsx|mjs|cjs|mts|cts|javascript|typescript|json|jsonc|json5|vue|svelte)$/;
const SLASH_RE = /^(java|kotlin|kt|c|h|cpp|c\+\+|hpp|cs|csharp|go|rust|rs|swift|dart|scala|php|css|scss|less|groovy)$/;
const HASH_RE = /^(py|python|sh|bash|zsh|shell|console|powershell|ps1|pwsh|rb|ruby|yaml|yml|toml|ini|env|dockerfile|makefile|r|perl|elixir)$/;
const DASH_RE = /^(sql|lua|postgresql|mysql|sqlite)$/;

function buildPattern(comment: string, words: string, flags = 'g'): RegExp {
  return new RegExp(
    `('(?:\\\\.|[^'\\\\])*'|"(?:\\\\.|[^"\\\\])*"|\`(?:\\\\.|[^\`\\\\])*\`)|(${comment})|\\b(${words})\\b|\\b(string|number|boolean|unknown|void|never|any|Promise|Record|Array|Readonly|Map|Set|Error|[A-Z][A-Za-z0-9_]*)\\b|(\\b[a-z_][A-Za-z0-9_]*)(?=\\s*\\(|\\s*<[^>]+>\\s*\\()|\\b(\\d+(?:\\.\\d+)?)\\b`,
    flags,
  );
}

const SCRIPT = buildPattern('\\/\\/.*$', SCRIPT_WORDS);
const SLASH = buildPattern('\\/\\/.*$|\\/\\*.*?\\*\\/', `${SCRIPT_WORDS}|${MORE_WORDS}`);
const HASH = buildPattern('(?<!\\S)#.*$', `${SCRIPT_WORDS}|${MORE_WORDS}`);
const DASH = buildPattern('--.*$', MORE_WORDS, 'gi');

const MARKUP_RE = /^(html|htm|xml|svg|xhtml)$/;
const MARKUP = /(<!--.*?(?:-->|$))|(<\/?[A-Za-z][\w:-]*|\/?>)|([\w:@-]+)(?==["'{])|("[^"]*"|'[^']*')(?=[^<]*>)/g;

/** Colors tags, attributes and their values. The text of the page stays plain. */
function highlightMarkup(line: string): React.ReactNode {
  const nodes: React.ReactNode[] = [];
  let end = 0;
  for (const match of line.matchAll(MARKUP)) {
    if (match.index > end) nodes.push(line.slice(end, match.index));
    const color = match[1] ? 'var(--fa)' : match[2] ? 'var(--syn-ty)' : match[3] ? 'var(--syn-kw)' : 'var(--syn-str)';
    nodes.push(
      <span key={match.index} style={{ color }}>
        {match[0]}
      </span>,
    );
    end = match.index + match[0].length;
  }
  if (end < line.length) nodes.push(line.slice(end));
  return nodes;
}

/** Colors a line of a file. Kinds of files we cannot read stay plain. */
export function highlightFileLine(line: string, path: string): React.ReactNode {
  const name = path.split('.').pop()!.toLowerCase();
  return isKnownLanguage(name) ? highlightCodeLine(line, name) : line || ' ';
}

export function isKnownLanguage(name: string): boolean {
  const word = name.split(' ')[0]!;
  return MARKUP_RE.test(word) || SCRIPT_RE.test(word) || SLASH_RE.test(word) || HASH_RE.test(word) || DASH_RE.test(word);
}

/** Colors a line of code. Without a language it is read as TypeScript. */
export function highlightCodeLine(line: string, language = 'ts'): React.ReactNode {
  if (!line) return ' ';
  const name = language.split(' ')[0]!;
  if (MARKUP_RE.test(name)) return highlightMarkup(line);
  const pattern = SLASH_RE.test(name) ? SLASH : HASH_RE.test(name) ? HASH : DASH_RE.test(name) ? DASH : SCRIPT;
  const nodes: React.ReactNode[] = [];
  let end = 0;
  for (const match of line.matchAll(pattern)) {
    if (match.index > end) nodes.push(line.slice(end, match.index));
    const color = match[1]
      ? 'var(--syn-str)'
      : match[2]
        ? 'var(--fa)'
        : match[3]
          ? 'var(--syn-kw)'
          : match[4]
            ? 'var(--syn-ty)'
            : match[5]
              ? 'var(--syn-fn)'
              : 'var(--syn-nu)';
    nodes.push(
      <span key={match.index} style={{ color }}>
        {match[0]}
      </span>,
    );
    end = match.index + match[0].length;
  }
  if (end < line.length) nodes.push(line.slice(end));
  return nodes;
}

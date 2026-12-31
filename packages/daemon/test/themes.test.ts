import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  cleanStyle,
  DEFAULT_OWN_THEME,
  readThemeFile,
  RpcParamSchemas,
  writeThemeFile,
  type OwnTheme,
} from '@kumpanya/protocol';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { DaemonStore } from '../src/db/store.js';

const theme: OwnTheme = {
  ...DEFAULT_OWN_THEME,
  id: 'own_a1',
  name: 'Night shift',
  mode: 'dark',
  colors: { background: '#10141f', sidebar: '#0c0f18', text: '#e8ecf5', accent: '#7fb2ff', message: '#1f2a42' },
  picture: 'data:image/webp;base64,AAAA',
  edge: 'snow',
  style: 'message { color: gold; }',
};

describe('themes of the user', () => {
  let dir: string;
  let store: DaemonStore;

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kumpanya-themes-'));
    store = new DaemonStore(dir);
  });

  afterEach(() => {
    store.close();
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('keeps, changes and deletes them', () => {
    store.saveTheme(theme);
    store.saveTheme({ ...theme, id: 'own_b2', name: 'Second' });
    store.saveTheme({ ...theme, name: 'New name' });
    expect(store.listThemes().map((t) => t.name)).toEqual(['New name', 'Second']);

    store.updateSettings({ theme: 'own_a1' });
    expect(store.getSettings().theme).toBe('own_a1');
    store.deleteTheme('own_b2');
    expect(store.getSettings().theme).toBe('own_a1');
    store.deleteTheme('own_a1');
    expect(store.listThemes()).toEqual([]);
    expect(store.getSettings().theme).toBe('dark');
  });

  it('refuses a picture or a color that is something else', () => {
    const schema = RpcParamSchemas['theme.save'];
    expect(schema.safeParse(theme).success).toBe(true);
    expect(schema.safeParse({ ...theme, picture: 'https://example.com/a.png' }).success).toBe(false);
    expect(schema.safeParse({ ...theme, picture: 'data:image/svg+xml;base64,AAAA' }).success).toBe(false);
    expect(schema.safeParse({ ...theme, colors: { ...theme.colors, text: 'red;}' } }).success).toBe(false);
    expect(schema.safeParse({ ...theme, id: 'dark' }).success).toBe(false);
  });
});

describe('theme files', () => {
  it('come back as they were, under a new id', () => {
    expect(readThemeFile(writeThemeFile(theme), 'own_new')).toEqual({ ...theme, id: 'own_new' });
    expect(writeThemeFile(theme)).not.toContain('own_a1');
  });

  it('drop what this version does not know', () => {
    const file = JSON.stringify({
      ...JSON.parse(writeThemeFile(theme)),
      frame: 'holograph',
      motion: 7,
      picture: 'https://example.com/track.png',
      script: 'alert(1)',
      name: 'x'.repeat(90),
    });
    const read = readThemeFile(file, 'own_new');
    expect(read).toMatchObject({ frame: 'thin', motion: 'none', picture: null, edge: 'snow' });
    expect(read?.name).toHaveLength(40);
    expect(read).not.toHaveProperty('script');
  });

  it('are refused without colors or in another format', () => {
    for (const text of ['no json', 'null', '[]', '{}', '{"format":"kumpanya-theme","name":"a","mode":"dark"}']) {
      expect(readThemeFile(text, 'own_new')).toBeNull();
    }
  });
});

describe('the style of a theme', () => {
  const judge = { isValid: () => true, isFaint: (value: string) => value === 'transparent' };
  const kept = (style: string) =>
    cleanStyle(style, judge).rules.flatMap((rule) =>
      rule.declarations.map((d) => `${rule.part}${rule.state && `:${rule.state}`} ${d.property}: ${d.value}`),
    );

  it('keeps colors, gradients, borders and shadows of known parts', () => {
    expect(
      kept(`message-box { border: 2px solid gold; box-shadow: 0 0 24px #f0a04b55 }
        message:hover { background: linear-gradient(90deg, #6e1c17 0%, rgb(140 36 56)); }
        button { padding: 4px 12px; font-size: 14px; }`),
    ).toEqual([
      'message-box border: 2px solid gold',
      'message-box box-shadow: 0 0 24px #f0a04b55',
      'message:hover background: linear-gradient(90deg, #6e1c17 0%, rgb(140 36 56))',
      'button padding: 4px 12px',
      'button font-size: 14px',
    ]);
  });

  it.each([
    'message { background: url(https://example.com/a.png) }',
    'message { background: u\\72l(//example.com) }',
    'message { background: image-set("x" 1x) }',
    'message { background: var(--x) }',
    'message { display: none }',
    'message { position: fixed }',
    'message { opacity: 0 }',
    'message { margin: -900px }',
    'message { color: transparent }',
    'message { color: red !important }',
    'message { font-size: 0 }',
    'message { font-size: 2px }',
    'message { font-size: 200px }',
    'message { font-size: 90em }',
    'message { line-height: 0 }',
    'message { padding: 9999px }',
    'message { padding: 50% }',
    'message { letter-spacing: -1em }',
    'message { box-shadow: 0 0 0 9999px red }',
    'message { box-shadow: 0 0 0 1e9px red }',
    'message, body { color: red }',
    'body { color: red }',
    '* { color: red }',
    'message button { color: red }',
    'constructor { color: red }',
    '</style><img src=x onerror=alert(1)> { color: red }',
    '@import "x";',
    'message { color: red',
  ])('leaves out %s', (style) => {
    expect(kept(style)).toEqual([]);
    expect(cleanStyle(style, judge).leftOut).not.toEqual([]);
  });

  it('says which line it left out and why, also after a comment', () => {
    const style = '/* one\ntwo */\nmessage {\n  color: gold;\n  display: none;\n}\n\nbody { color: red }';
    expect(cleanStyle(style, judge).leftOut).toEqual([
      { line: 5, text: 'display: none', reason: 'could hide or move something' },
      { line: 8, text: 'body', reason: 'is not a part of the window' },
    ]);
  });
});

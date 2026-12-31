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
import { startDaemon } from '../src/server/daemon.js';
import { buildThemePrompt, parseThemeReply } from '../src/server/theme-maker.js';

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

    store.updateSettings({ lightTheme: 'own_a1', darkTheme: 'own_a1' });
    expect(store.getSettings().darkTheme).toBe('own_a1');
    store.deleteTheme('own_b2');
    expect(store.getSettings().lightTheme).toBe('own_a1');
    store.deleteTheme('own_a1');
    expect(store.listThemes()).toEqual([]);
    expect(store.getSettings()).toMatchObject({ lightTheme: 'dark', darkTheme: 'dark' });
  });

  it('reads a theme from before the picture could be made larger', () => {
    const { zoom: _zoom, ...old } = theme;
    store.saveTheme(old as OwnTheme);
    expect(store.listThemes()).toEqual([{ ...theme, zoom: 100 }]);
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

describe('the theme maker', () => {
  const { id: _id, picture: _picture, edgePicture: _edge, focus: _focus, zoom: _zoom, ...settings } = theme;
  const question = { theme: settings, picture: 'own', problems: ['Line 3: url() loads a file'], talk: [{ by: 'user' as const, text: 'Make it warmer' }] };

  it('gets the settings, the talk and the problems, but no picture', () => {
    const prompt = buildThemePrompt(question);
    for (const part of ['Night shift', 'Make it warmer', 'url() loads a file', '"kilim"', 'You cannot see it']) {
      expect(prompt).toContain(part);
    }
    expect(prompt).not.toContain('base64');
    expect(buildThemePrompt({ ...question, picture: 'alps' })).toContain('uses the picture "alps"');
  });

  it('may only change known settings', () => {
    const reply = {
      text: ' Warmer now. ',
      changes: {
        colors: { accent: '#f0a04b', text: 'red', glow: '#ffffff' },
        frame: 'gold',
        edge: 'own',
        corners: 'spiky',
        strength: 900,
        picture: 'https://example.com/a.png',
        id: 'own_other',
        edgePicture: 'x',
      },
    };
    expect(parseThemeReply(`Here it is:\n\`\`\`json\n${JSON.stringify(reply)}\n\`\`\``)).toEqual({
      text: 'Warmer now.',
      changes: { colors: { accent: '#f0a04b' }, frame: 'gold' },
    });
    expect(parseThemeReply('{"text":"","changes":{"picture":null}}')).toEqual({ text: '', changes: { picture: null } });
    expect(parseThemeReply('{"text":"","changes":{"picture":"constructor"}}')).toBeUndefined();
    expect(parseThemeReply('I cannot do that.')).toBeUndefined();
  });

  it('answers through a CLI, says why it could not, and can be stopped', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kumpanya-maker-'));
    const script = path.join(dir, 'fake.js');
    fs.writeFileSync(
      script,
      `#!${process.execPath}
let input = '';
process.stdin.on('data', (d) => (input += d)).on('end', () => {
  const all = input + process.argv.join(' ');
  if (all.includes('HANG')) return setInterval(() => {}, 1000);
  const text = all.includes('BABBLE') ? 'no' : JSON.stringify({ text: 'Done', changes: { frame: 'gold' } });
  console.log(JSON.stringify({ type: 'result', subtype: 'success', result: text }));
});
`,
    );
    let cli = script;
    if (process.platform === 'win32') {
      cli = path.join(dir, 'fake.cmd');
      fs.writeFileSync(cli, '@ECHO off\r\n"%_prog%"  "%dp0%\\fake.js" %*\r\n');
    } else fs.chmodSync(script, 0o755);

    const daemon = await startDaemon({ kumpanyaHome: path.join(dir, 'home') });
    const rpc = async (method: string, params: unknown) => {
      const res = await fetch(`http://127.0.0.1:${daemon.port}/rpc`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${daemon.token}` },
        body: JSON.stringify({ id: 't', method, params }),
      });
      return (await res.json()) as { result?: unknown; error?: { message: string } };
    };
    const ask = (text: string, requestId: string) =>
      rpc('theme.ask', { ...question, talk: [{ by: 'user', text }], requestId, provider: 'claude', model: null });
    try {
      await rpc('settings.update', { cliOverrides: { claude: cli } });
      expect((await ask('Gold please', 'a')).result).toEqual({ text: 'Done', changes: { frame: 'gold' } });
      expect((await ask('BABBLE', 'b')).error?.message).toContain('could not be read');
      const hanging = ask('HANG', 'c');
      await new Promise((resolve) => setTimeout(resolve, 700));
      await rpc('theme.stopAsking', { requestId: 'c' });
      expect((await hanging).error?.message).toContain('gave no answer');
    } finally {
      await daemon.close();
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
    }
  }, 30_000);
});

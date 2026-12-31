import type { ModelPreset } from '@kumpanya/protocol';
import { describe, expect, it } from 'vitest';
import { parseTitle, pickSmallModel, titleFromMessage } from '../src/cli/chat-title.js';

const presets = (...ids: string[]): ModelPreset[] => ids.map((id) => ({ id, label: id }));

describe('chat titles', () => {
  it('picks only small models, from the vendor the chat already uses', () => {
    expect(pickSmallModel('claude', [])).toBe('haiku');
    expect(pickSmallModel('codex', presets('gpt-5', 'gpt-5-mini'))).toBe('gpt-5-mini');
    expect(pickSmallModel('agy', presets('gemini-3-pro'))).toBeUndefined();
    expect(pickSmallModel('opencode', presets('a/big', 'b/nano', 'a/nano'), 'a/big')).toBe('a/nano');
    expect(pickSmallModel('opencode', presets('b/nano'))).toBeUndefined();
  });

  it('cleans a reply and refuses anything that is not a title', () => {
    expect(parseTitle('**Title: Login colours.**')).toBe('Login colours');
    expect(parseTitle('Title: "Giriş sayfası renkleri"\n')).toBe('Giriş sayfası renkleri');
    expect(parseTitle('Sure!\nLogin colours')).toBeUndefined();
    expect(parseTitle('x'.repeat(61))).toBeUndefined();
    expect(parseTitle('')).toBeUndefined();
  });

  it('shortens the first line of a message', () => {
    expect(titleFromMessage('\n  Fix it \nmore')).toBe('Fix it');
    expect(titleFromMessage('a'.repeat(80))).toHaveLength(60);
  });
});

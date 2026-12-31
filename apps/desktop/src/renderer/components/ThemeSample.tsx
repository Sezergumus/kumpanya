import React from 'react';
import { ArrowUp, Plus } from 'lucide-react';
import { middleRef } from '../lib/middle';
import { Button, IconButton } from './Button';

export type SampleScreen = 'new' | 'chat';

const SCREENS: { id: SampleScreen; label: string }[] = [
  { id: 'new', label: 'New task' },
  { id: 'chat', label: 'Chat' },
];

const NOTHING = () => undefined;

/** What a theme does to the two main screens, built from the same parts. Nothing in it works. */
export function ThemeSample({ screen, onScreen }: { screen: SampleScreen; onScreen: (screen: SampleScreen) => void }) {
  return (
    <div
      ref={middleRef}
      className="flex min-h-0 min-w-0 flex-1 flex-col"
      style={{ backgroundColor: 'var(--main-bg)' }}
    >
      <div className="flex shrink-0 justify-center pt-4">
        <div role="group" aria-label="Preview" className="kumpanya-glass flex gap-1 p-1">
          {SCREENS.map(({ id, label }) => (
            <Button key={id} variant="ghost" size="sm" aria-pressed={screen === id} active={screen === id} onClick={() => onScreen(id)}>
              {label}
            </Button>
          ))}
        </div>
      </div>
      {screen === 'new' ? (
        <div className="kumpanya-start flex min-h-0 flex-1 flex-col items-center justify-center px-6 pb-10">
          <div className="w-full max-w-[760px]">
            <div className="kumpanya-glass mb-2 w-fit px-2.5 py-1 text-[15px] font-medium" style={{ color: 'var(--ink)' }}>
              New task in website
            </div>
            <div
              data-part="start"
              className="rounded-[12px] border"
              style={{ backgroundColor: 'var(--in)', borderColor: 'var(--l2)' }}
            >
              <SampleBox rows={4} placeholder="Describe a task for Claude Code…" action="Start" />
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="min-h-0 flex-1 overflow-y-auto px-6 py-6">
            <div className="mx-auto w-full max-w-[760px]">
              <div
                data-part="message"
                className="mb-6 ml-auto w-fit max-w-[82%] rounded-[12px] px-4 py-2 text-[15px] leading-[1.55]"
                style={{ backgroundColor: 'var(--me)', color: 'var(--ink)' }}
              >
                Show a friendly greeting on the first page
              </div>
              <div data-part="answer" className="text-[15px] leading-[1.6]" style={{ color: 'var(--ink)' }}>
                <p>
                  The greeting is in place. It reads the name from the settings, and{' '}
                  <span style={{ color: 'var(--ac-fg)' }}>greeting.css</span> holds the style.
                </p>
                <div className="kumpanya-code no-ligatures my-4 px-4 py-3 font-mono text-[13px] leading-[1.6] whitespace-pre">
                  <span style={{ color: 'var(--syn-fn)' }}>.greeting</span>
                  {' {\n  color: '}
                  <span style={{ color: 'var(--syn-str)' }}>teal</span>
                  {';\n}'}
                </div>
                <p>Tell me if the wording should be friendlier.</p>
                <p className="mt-2 text-[12px]" style={{ color: 'var(--mu)' }}>
                  Claude Code, 12 seconds
                </p>
              </div>
            </div>
          </div>
          <div className="shrink-0 px-6 pb-3">
            <div
              className="kumpanya-composer mx-auto max-w-[760px] rounded-[12px] border"
              style={{ backgroundColor: 'var(--in)', borderColor: 'var(--l2)' }}
            >
              <SampleBox rows={1} placeholder="Write a message…" />
            </div>
          </div>
        </>
      )}
    </div>
  );
}

function SampleBox({ rows, placeholder, action }: { rows: number; placeholder: string; action?: string }) {
  return (
    <>
      <textarea
        aria-label="Sample message box"
        rows={rows}
        placeholder={placeholder}
        className="block w-full resize-none bg-transparent px-4 pt-3 pb-1.5 text-[15px] leading-[1.5] outline-none placeholder:text-[var(--fa)]"
        style={{ color: 'var(--ink)' }}
      />
      <div className="flex items-center gap-1 px-2.5 pb-2" data-composer-toolbar="">
        <IconButton aria-label="Add" onClick={NOTHING}>
          <Plus size={16} strokeWidth={1.7} />
        </IconButton>
        <Button variant="ghost" size="sm" className="ml-auto" onClick={NOTHING}>
          Claude Code
        </Button>
        <Button variant="ghost" size="sm" onClick={NOTHING}>
          Auto
        </Button>
        <Button variant="primary" aria-label={action ?? 'Send'} className={action ? 'ml-1' : 'kumpanya-btn-square ml-1'} onClick={NOTHING}>
          {action ?? <ArrowUp size={16} strokeWidth={2} />}
        </Button>
      </div>
    </>
  );
}

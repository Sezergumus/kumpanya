import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Square } from 'lucide-react';
import type { BotAvatar as BotAvatarData, DetectedCli, ProviderId } from '@kumpanya/protocol';
import type { DaemonClient } from '../lib/client';
import { setDraftNote, undoDraft, type ThemeDraft } from '../lib/themeDraft';
import { askThemeMaker, findProblems, readMakerChoice, saveMakerChoice, stopThemeMaker } from '../lib/themeMaker';
import { BotAvatar } from './BotAvatar';
import { Button } from './Button';
import { ModelMenu } from './ModelMenu';

export const THEME_MAKER_AVATAR: BotAvatarData = { body: 'round', eyes: 'three', head: 'feelers', mouth: 'smile', color: '#d78db2' };

const IDEAS = ['Like an old letter', 'A cabin in the snow', 'Warmer', 'Calmer', 'Let it look like a night city'];

/** The talk with the bot that changes the theme in the editor. */
export function ThemeMaker({
  draft,
  client,
  clis,
  defaultProvider,
}: {
  draft: ThemeDraft;
  client: DaemonClient | null;
  clis: DetectedCli[];
  defaultProvider: ProviderId;
}) {
  const { talk, asking, note, theme } = draft;
  const [choice, setChoice] = useState(() => readMakerChoice(clis, defaultProvider));
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const problems = useMemo(() => findProblems(theme), [theme]);

  useLayoutEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight });
  }, [talk, asking]);
  useLayoutEffect(() => inputRef.current?.focus(), []);

  const send = (text: string) => {
    if (!client || asking || !text.trim()) return;
    setDraftNote('');
    void askThemeMaker(client, choice, text.trim());
  };
  const last = talk.at(-1);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div ref={listRef} aria-live="polite" className="min-h-0 flex-1 space-y-4 overflow-y-auto px-4 py-4 leading-[1.5]">
        <div className="flex gap-2.5">
          <BotAvatar avatar={THEME_MAKER_AVATAR} size={28} mood={asking ? 'work' : 'open'} className="shrink-0" />
          <p className="pt-1">Tell me how the window should feel. I change the same settings you find under Adjust.</p>
        </div>
        {talk.length === 0 && (
          <div className="flex flex-wrap gap-1">
            {IDEAS.map((idea) => (
              <Button key={idea} size="sm" disabled={!client} onClick={() => send(idea)}>
                {idea}
              </Button>
            ))}
          </div>
        )}
        {talk.map((entry, i) =>
          entry.by === 'user' ? (
            <p
              key={i}
              className="ml-auto w-fit max-w-[85%] rounded-[12px] px-3 py-2 break-words whitespace-pre-wrap"
              style={{ backgroundColor: 'var(--me)' }}
            >
              {entry.text}
            </p>
          ) : (
            <div key={i} className="space-y-2">
              {entry.text && (
                <p className="break-words whitespace-pre-wrap" style={entry.isError ? { color: 'var(--mu)' } : undefined}>
                  {entry.text}
                </p>
              )}
              {entry.changes && (
                <ul className="space-y-1 text-[12px]" style={{ color: 'var(--mu)' }}>
                  {entry.changes.map(({ label, value, isColor }) => (
                    <li key={label} className="flex items-center gap-2">
                      <span
                        aria-hidden="true"
                        className={isColor ? 'h-3 w-3 shrink-0 rounded-[3px]' : 'mx-1 h-1 w-1 shrink-0 rounded-full'}
                        style={isColor ? { backgroundColor: value, boxShadow: 'inset 0 0 0 1px var(--l2)' } : { backgroundColor: 'var(--fa)' }}
                      />
                      <span className="truncate">
                        {label}: {value}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
              {entry === last && !asking && (
                <div className="flex gap-1">
                  {entry.after === theme && (
                    <Button size="sm" onClick={undoDraft}>
                      Take back
                    </Button>
                  )}
                  {entry.changes && problems.length > 0 && (
                    <Button size="sm" title={problems.join('\n')} onClick={() => send('Fix the problems in the style.')}>
                      {problems.length === 1 ? 'Fix 1 problem' : `Fix ${problems.length} problems`}
                    </Button>
                  )}
                </div>
              )}
            </div>
          ),
        )}
        {asking && (
          <p className="kumpanya-dot-running" style={{ color: 'var(--mu)' }}>
            Working on the theme…
          </p>
        )}
      </div>
      <div className="shrink-0 px-3 pb-3">
        <div className="rounded-[12px] border focus-within:border-[var(--ac-fg)]" style={{ borderColor: 'var(--l2)', backgroundColor: 'var(--in)' }}>
          <textarea
            ref={inputRef}
            rows={2}
            maxLength={2000}
            aria-label="Message to the theme maker"
            placeholder="Describe a place, a mood or a change…"
            value={note}
            onChange={(e) => setDraftNote(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
              e.preventDefault();
              send(note);
            }}
            className="kumpanya-grow block min-h-[54px] !max-h-[160px] w-full bg-transparent px-3 pt-2.5 pb-1 text-[14px] leading-[1.5] outline-none placeholder:text-[var(--fa)]"
          />
          <div className="@container flex items-center justify-between gap-2 px-2 pb-2">
            <ModelMenu
              provider={choice.provider}
              model={choice.model ?? undefined}
              clis={clis}
              onChange={(provider, model) => {
                const next = { provider, model };
                setChoice(next);
                saveMakerChoice(next);
              }}
            />
            {asking ? (
              <Button variant="danger" aria-label="Stop" title="Stop" className="kumpanya-btn-square" onClick={() => stopThemeMaker(client)}>
                <Square size={12} fill="currentColor" strokeWidth={0} />
              </Button>
            ) : (
              <Button
                variant="primary"
                aria-label="Send"
                title="Send (Enter)"
                disabled={!client || !note.trim()}
                className="kumpanya-btn-square"
                onClick={() => send(note)}
              >
                <ArrowUp size={16} strokeWidth={2} />
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

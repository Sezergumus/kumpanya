import React, { useEffect, useMemo, useRef } from 'react';
import type { AgentEvent, Bot, RunRecord } from '@kumpanya/protocol';
import { buildTalk, type TalkItem, type TalkMessage } from '../lib/crew';
import { MarkdownProse } from '../lib/markdown';
import { BotAvatar } from './BotAvatar';
import { QueueActions, type QueueHandlers } from './QueuedMessages';
import { QuestionAnswers } from './QuestionAnswers';

type AnswerQuestion = (jobId: string, text: string) => Promise<boolean>;

function Message({
  item,
  last,
  onAnswer,
  queueHandlers,
}: {
  item: TalkMessage;
  last: boolean;
  onAnswer?: AnswerQuestion;
  queueHandlers?: QueueHandlers;
}) {
  const { from, to } = item;
  return (
    <li className="flex gap-2.5 px-4 py-2">
      {from && from !== 'user' ? (
        <BotAvatar avatar={from.avatar} size={28} mood={last ? 'happy' : 'open'} />
      ) : (
        <span
          aria-hidden="true"
          className="grid h-[28px] w-[28px] shrink-0 place-items-center rounded-full text-[11px] font-semibold"
          style={{ backgroundColor: 'var(--me)', color: 'var(--mu)' }}
        >
          {from ? 'You' : '?'}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="text-[13px] leading-[1.4]">
          <span className="font-semibold" style={{ color: 'var(--ink)' }}>
            {from === 'user' ? 'You' : (from?.name ?? 'Deleted bot')}
          </span>
          <span style={{ color: 'var(--mu)' }}>
            {' to '}
            {to === 'user' ? 'you' : to === 'all' ? 'everyone' : (to?.name ?? 'a deleted bot')}
            {item.job && `, ${item.job}`}
          </span>
        </div>
        {item.work && (
          <div className="text-[12px]" style={{ color: 'var(--mu)' }}>
            {item.work}
          </div>
        )}
        <div
          className="text-[13.5px] leading-[1.5] break-words"
          style={{ color: item.failed ? 'var(--rd)' : 'var(--ink)' }}
        >
          {from !== 'user' ? (
            <MarkdownProse content={item.text} taskId={item.taskId} folds />
          ) : (
            <p className="whitespace-pre-wrap">{item.text}</p>
          )}
        </div>
        {item.question && onAnswer && (
          <div className="mt-1.5 mb-1">
            <QuestionAnswers
              options={item.question.options}
              onAnswer={(text) => onAnswer(item.question!.jobId, text)}
            />
          </div>
        )}
        {item.unread && (
          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
            {item.unread}
          </div>
        )}
        {item.waiting && queueHandlers && (
          <div className="-ml-2">
            <QueueActions id={item.id} isRunning {...item.waiting} {...queueHandlers} />
          </div>
        )}
      </div>
    </li>
  );
}

/** What bots say to each other in a task, as one short conversation. */
export function CrewTalk({
  runs,
  eventsByRun,
  bots,
}: {
  runs: readonly RunRecord[];
  eventsByRun: Record<string, AgentEvent[]>;
  bots: readonly Bot[];
}) {
  const items = useMemo(() => buildTalk(runs, eventsByRun, bots), [runs, eventsByRun, bots]);
  return (
    <TalkList
      label="Crew talk"
      items={items}
      empty="Bots have not talked to each other here yet. When one asks another for help, you can read it here."
    />
  );
}

/** A conversation that stays at its newest message unless the user scrolled up. */
export function TalkList({
  label,
  items,
  empty,
  onAnswer,
  queueHandlers,
}: {
  label: string;
  items: readonly TalkItem[];
  empty: string;
  /** Answers a question a bot asked the user. */
  onAnswer?: AnswerQuestion;
  /** For messages of the user that nobody has read yet. */
  queueHandlers?: QueueHandlers;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const nearBottom = useRef(true);
  const lastId = items.at(-1)?.id;

  useEffect(() => {
    const el = scrollRef.current;
    if (el && nearBottom.current) el.scrollTop = el.scrollHeight;
  }, [items.length, lastId]);

  // The list also gets shorter, when the message box below it grows.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      if (nearBottom.current) el.scrollTop = el.scrollHeight;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const running = items.some((item) => item.type === 'activity');
  return (
    <div
      ref={scrollRef}
      onScroll={(e) => {
        const el = e.currentTarget;
        nearBottom.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
      }}
      className="min-h-0 flex-1 overflow-y-auto py-2"
    >
      {items.length === 0 ? (
        <p className="px-4 py-2 text-[13px] leading-[1.5]" style={{ color: 'var(--mu)' }}>
          {empty}
        </p>
      ) : (
        <ul aria-label={label}>
          {items.map((item, idx) =>
            item.type === 'message' ? (
              <Message
                key={item.id}
                item={item}
                onAnswer={onAnswer}
                queueHandlers={queueHandlers}
                last={!running && idx === items.length - 1 && !item.failed}
              />
            ) : item.type === 'note' ? (
              <li
                key={item.id}
                className="py-1 pr-4 pl-[54px] text-[12px]"
                style={{ color: 'var(--mu)' }}
              >
                {item.text}
              </li>
            ) : (
              <li key={item.id} className="flex items-center gap-2.5 px-4 py-2 text-[13px]">
                <BotAvatar avatar={item.bot.avatar} size={28} mood="work" />
                <span className="min-w-0 truncate" style={{ color: 'var(--mu)' }}>
                  <span style={{ color: 'var(--ink)' }}>{item.bot.name}</span> is {item.text}
                </span>
              </li>
            ),
          )}
        </ul>
      )}
    </div>
  );
}

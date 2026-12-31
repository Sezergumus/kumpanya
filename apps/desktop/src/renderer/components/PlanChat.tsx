import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Users, X, Zap } from 'lucide-react';
import {
  getOpenQuestion,
  type AgentEvent,
  type Bot,
  type Orchestration,
  type RunRecord,
} from '@kumpanya/protocol';
import { clearDraft, prependDraft, useDraft } from '../lib/drafts';
import { usePanelWidth } from '../lib/panelWidth';
import { PanelResizer } from './PanelResizer';
import {
  applyComposerTrigger,
  detectComposerTrigger,
  filterBotsForQuery,
  filterFilesForQuery,
  findActiveMentions,
  getBotMentionToken,
  getFileMentionToken,
} from '../lib/mentions';
import { useFileLinks } from '../lib/fileLinks';
import { canInterrupt } from '../lib/queue';
import { botsOfPlan, buildPlanTalk } from '../lib/planChat';
import { hasPlanStarted } from '../lib/planView';
import { BotAvatar } from './BotAvatar';
import { Button, IconButton } from './Button';
import { ComposerSuggestPopover } from './ComposerSuggestPopover';
import { TalkList } from './CrewTalk';
import { QuotaHoldRow } from './QuotaHoldRow';
import { SEND_NOW_HINT, type QueueHandlers } from './QueuedMessages';
import { Select } from './Select';

const EVERYONE = 'everyone';

/** The user and all bots of a plan in one conversation, as a page or as a panel next to the Atelier. */
export function PlanChat({
  ref,
  open,
  plan,
  bots,
  runsByTask,
  eventsByRun,
  jobId,
  onSelectJob,
  closedNote,
  writeRequest,
  onSend,
  onQueueAction,
  onGoOn,
  planBlock,
  onRevise,
  onClose,
}: {
  ref?: React.Ref<HTMLElement>;
  /** False while it slides out. */
  open: boolean;
  plan: Orchestration;
  bots: readonly Bot[];
  runsByTask: Record<string, RunRecord[]>;
  eventsByRun: Record<string, AgentEvent[]>;
  /** The job whose conversation is shown and written to. Null is everyone. */
  jobId: string | null;
  onSelectJob: (jobId: string | null) => void;
  /** Why nobody can be written to any more. */
  closedNote: string | null;
  /** Goes up each time the user asks to write, and moves the cursor into the message box. */
  writeRequest: number;
  /** False when it could not be sent. */
  onSend: (text: string, jobIds?: string[], now?: boolean) => Promise<boolean>;
  /** For a message nobody has read yet. False when it was too late. */
  onQueueAction: (messageId: string, action: 'sendNow' | 'unsend') => Promise<boolean>;
  /** Goes on although a limit is low. */
  onGoOn: () => Promise<void>;
  /** The plan with its jobs, for the page. */
  planBlock?: React.ReactNode;
  /** Writes to the planner, as long as nothing has started. */
  onRevise?: (text: string) => Promise<boolean>;
  /** Only for the panel. */
  onClose?: () => void;
}) {
  const isPage = !onClose;
  const isPlanning = plan.status === 'planning';
  const toPlanner = !hasPlanStarted(plan);
  const draftKey = `plan:${plan.id}`;
  const [draft, setDraft] = useDraft(draftKey);
  const width = usePanelWidth('planChat');
  const [cursor, setCursor] = useState(0);
  const [dismissed, setDismissed] = useState(false);
  const [suggestIdx, setSuggestIdx] = useState(0);
  const [sending, setSending] = useState(false);
  const cardRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (writeRequest > 0) textRef.current?.focus();
  }, [writeRequest]);

  const planBots = useMemo(() => {
    const working = new Set(plan.subtasks.map((s) => s.botId));
    return botsOfPlan(plan, bots).filter((b) => working.has(b.id));
  }, [plan, bots]);
  const botOf = (id: string | undefined) => planBots.find((b) => b.id === id);
  const talk = useMemo(
    () => buildPlanTalk(plan, runsByTask, eventsByRun, bots),
    [plan, runsByTask, eventsByRun, bots],
  );
  const items = useMemo(
    () => talk.filter((t) => !jobId || t.jobIds.includes(jobId)).map((t) => t.item),
    [talk, jobId],
  );

  const job = plan.subtasks.find((s) => s.id === jobId);
  const mentioned = toPlanner ? [] : findActiveMentions(draft, planBots, []).bots;
  // A bot can have several jobs: the open ones are meant, or the last one when all are done.
  const mentionedJobs = mentioned.flatMap((bot) => {
    const jobs = plan.subtasks.filter((s) => s.botId === bot.id);
    const openJobs = jobs.filter((s) => s.status !== 'done');
    return openJobs.length > 0 ? openJobs : jobs.slice(-1);
  });
  const recipients = mentionedJobs.length > 0 ? mentionedJobs : job ? [job] : null;
  const nobodyLeft = !toPlanner && !recipients && plan.subtasks.every((s) => s.status === 'done');
  const canSend = Boolean(draft.trim()) && !nobodyLeft && !sending && !isPlanning;

  const trigger = dismissed ? null : detectComposerTrigger(draft, cursor);
  const suggested = trigger?.kind === 'bot' && !toPlanner ? filterBotsForQuery(planBots, trigger.query) : [];
  const links = useFileLinks();
  const suggestedFiles =
    trigger?.kind === 'bot' ? filterFilesForQuery(links, trigger.query) : [];
  const suggestCount = suggested.length + suggestedFiles.length;
  const activeIdx = Math.min(suggestIdx, suggestCount - 1);

  const mention = (token: string) => {
    if (!trigger) return;
    const { nextText, nextCursor } = applyComposerTrigger(draft, trigger, token);
    setDraft(nextText);
    setCursor(nextCursor);
    window.requestAnimationFrame(() => {
      textRef.current?.focus();
      textRef.current?.setSelectionRange(nextCursor, nextCursor);
    });
  };

  // Somebody is in the middle of something and would have to stop for this message.
  const canSendNow =
    canSend &&
    !toPlanner &&
    (recipients ?? plan.subtasks).some(
      (s) =>
        canInterrupt(s) &&
        (s.taskId ? runsByTask[s.taskId] : undefined)?.some((r) => r.status === 'running'),
    );
  const queueHandlers: QueueHandlers = {
    onSendNow: (id) => void onQueueAction(id, 'sendNow'),
    onRemove: (id) => void onQueueAction(id, 'unsend'),
    onEdit: (id) => {
      const text = plan.messages.find((m) => m.id === id)?.text ?? '';
      void onQueueAction(id, 'unsend').then((taken) => {
        if (!taken) return;
        prependDraft(draftKey, text, []);
        textRef.current?.focus();
      });
    },
  };

  const send = async (now = false) => {
    if (!canSend) return;
    setSending(true);
    const sent =
      toPlanner && onRevise
        ? await onRevise(draft.trim())
        : await onSend(draft.trim(), recipients?.map((s) => s.id), now);
    if (sent) clearDraft(draftKey);
    setSending(false);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (suggestCount > 0) {
      const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
      const pick = (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) || e.key === 'Tab';
      if (step || pick || e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (step) setSuggestIdx((activeIdx + step + suggestCount) % suggestCount);
        else if (pick) {
          const bot = suggested[activeIdx];
          mention(
            bot
              ? `@${getBotMentionToken(bot)}`
              : getFileMentionToken(suggestedFiles[activeIdx - suggested.length]!),
          );
        }
        else setDismissed(true);
        return;
      }
    }
    if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      e.preventDefault();
      void send(e.shiftKey && canSendNow);
    }
  };

  const hint = nobodyLeft
    ? 'All jobs are done. Pick a bot above or type @ to give one more work.'
    : mentionedJobs.length > 0
      ? `Goes to ${mentionedJobs.map((s) => `${botOf(s.botId)?.name} (${s.title})`).join(', ')}`
      : null;

  const jobSelect = (
    <Select
      ariaLabel="Whose conversation"
      size={isPage ? 'sm' : undefined}
      minMenuWidth={280}
      value={jobId ?? EVERYONE}
      onChange={(value) => onSelectJob(value === EVERYONE ? null : value)}
      options={[
        {
          value: EVERYONE,
          label: 'Everyone',
          icon: <Users size={16} strokeWidth={1.7} />,
        },
        ...plan.subtasks.map((s) => {
          const bot = botOf(s.botId);
          return {
            value: s.id,
            label: bot?.name ?? 'No bot',
            description: s.title,
            icon: bot && <BotAvatar avatar={bot.avatar} size={22} />,
          };
        }),
      ]}
    />
  );

  return (
    <>
    {!isPage && open && <PanelResizer name="planChat" />}
    <aside
      ref={ref}
      inert={!open}
      aria-label="Plan chat"
      className={isPage ? 'flex min-h-0 min-w-0 flex-1 flex-col' : 'flex shrink-0 flex-col border-l'}
      style={{
        width: isPage ? undefined : width, backgroundColor: isPage ? undefined : 'var(--bg)', borderColor: 'var(--ln)' }}
    >
      {!isPage && (
      <div
        className="flex h-[48px] shrink-0 items-center gap-2 border-b pr-2 pl-3"
        style={{ borderColor: 'var(--ln)' }}
      >
        <div className="min-w-0 flex-1">
          {jobSelect}
        </div>
        <IconButton title="Close chat" aria-label="Close chat" onClick={onClose}>
          <X size={16} strokeWidth={1.7} />
        </IconButton>
      </div>
      )}

      <TalkList
        key={`${plan.id}:${jobId ?? ''}`}
        label="Plan chat"
        items={items}
        empty="Nothing was said here yet."
        queueHandlers={closedNote ? undefined : queueHandlers}
        onAnswer={closedNote ? undefined : (id, text) => onSend(text, [id])}
        wide={isPage}
        block={
          !planBlock ? undefined : {
            after: plan.requests.at(-1)?.id ?? 'goal',
            version: `${plan.status} ${plan.subtasks.length}`,
            content: planBlock,
          }
        }
      />

      <div className={isPage ? 'mx-auto w-full max-w-[808px] shrink-0 px-6 pb-3' : 'shrink-0 p-3'}>
        {closedNote ? (
          <p className="px-1 text-[12px]" style={{ color: 'var(--mu)' }}>
            {closedNote}
          </p>
        ) : (
          <>
            {plan.status === 'running' && plan.quotaHold && (
              <QuotaHoldRow plan={plan} hold={plan.quotaHold} onGoOn={onGoOn} />
            )}
            {hint && (
              <p className="mb-1.5 px-1 text-[12px]" style={{ color: 'var(--mu)' }}>
                {hint}
              </p>
            )}
            <div
              ref={cardRef}
              className="kumpanya-composer relative flex items-end rounded-[12px] border pr-2"
              style={{ backgroundColor: 'var(--in)', borderColor: 'var(--l2)' }}
            >
              <textarea
                ref={textRef}
                rows={2}
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setCursor(e.target.selectionStart);
                  setDismissed(false);
                  setSuggestIdx(0);
                }}
                onSelect={(e) => setCursor(e.currentTarget.selectionStart)}
                onKeyDown={onKeyDown}
                aria-label="Message to the bots"
                placeholder={
                  toPlanner
                    ? 'Ask for a change to the plan'
                    : job && getOpenQuestion(job)
                    ? `Answer ${botOf(job.botId)?.name ?? 'the bot'} in your own words`
                    : job
                      ? `Write to ${botOf(job.botId)?.name ?? 'the bot'}`
                      : 'Write to everyone, or @ a bot or file'
                }
                className={`block min-w-0 flex-1 resize-none bg-transparent leading-[1.5] outline-none placeholder:text-[var(--fa)] ${
                  isPage ? 'px-4 pt-3 pb-[46px] text-[15px]' : 'px-3 py-2.5 text-[13px]'
                }`}
                style={
                  {
                    color: 'var(--ink)',
                    minHeight: '62px',
                    maxHeight: '180px',
                    fieldSizing: 'content',
                  } as React.CSSProperties
                }
              />
              {isPage && (
                <div className="absolute bottom-2 left-2.5">
                  {toPlanner ? (
                    <span className="flex h-7 items-center px-1.5 text-[12px]" style={{ color: 'var(--mu)' }}>
                      To the planner
                    </span>
                  ) : (
                    jobSelect
                  )}
                </div>
              )}
              {canSendNow && (
                <Button
                  size="sm"
                  onClick={() => void send(true)}
                  title={`${SEND_NOW_HINT} (Ctrl+Shift+Enter)`}
                  className="mr-1.5 mb-2 shrink-0"
                >
                  <Zap size={12} strokeWidth={1.7} />
                  <span>Now</span>
                </Button>
              )}
              <Button
                variant="primary"
                disabled={!canSend}
                onClick={() => void send()}
                aria-label="Send"
                title="Send (Ctrl+Enter)"
                className="kumpanya-btn-square mb-2"
              >
                <ArrowUp size={16} strokeWidth={2} />
              </Button>
            </div>
            {trigger?.kind === 'bot' && (
              <ComposerSuggestPopover
                kind="bot"
                bots={suggested}
                files={suggestedFiles}
                skills={[]}
                activeIndex={activeIdx}
                anchorRef={cardRef}
                onHoverIndex={setSuggestIdx}
                onSelectBot={(bot) => mention(`@${getBotMentionToken(bot)}`)}
                onSelectFile={(file) => mention(getFileMentionToken(file))}
                onSelectSkill={() => {}}
                onClose={() => setDismissed(true)}
              />
            )}
          </>
        )}
      </div>
    </aside>
    </>
  );
}

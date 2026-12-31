import React, { useState } from 'react';
import { Check, ChevronRight, LoaderCircle, Minus, X } from 'lucide-react';
import type { Bot, Orchestration } from '@kumpanya/protocol';
import { botsOfPlan } from '../lib/planChat';
import { stagesOf, stagesOfPlan, type StageState } from '../lib/planStages';
import { BotAvatar } from './BotAvatar';
import { Collapse } from './Collapse';

const COLORS: Record<StageState, string> = {
  open: 'var(--fa)',
  now: 'var(--ac-fg)',
  done: 'var(--status-verified)',
  failed: 'var(--rd)',
  skipped: 'var(--mu)',
};
const WORDS: Record<StageState, string> = {
  open: 'Not yet',
  now: 'Now',
  done: 'Passed',
  failed: 'Failed',
  skipped: 'Skipped',
};

function StageIcon({ state }: { state: StageState }) {
  const icon = { size: 14, strokeWidth: 2, 'aria-hidden': true, className: 'shrink-0', style: { color: COLORS[state] } };
  if (state === 'now') return <LoaderCircle {...icon} className="kumpanya-spin shrink-0" />;
  if (state === 'done') return <Check {...icon} />;
  if (state === 'failed') return <X {...icon} />;
  if (state === 'skipped') return <Minus {...icon} />;
  return (
    <span className="grid h-3.5 w-3.5 shrink-0 place-items-center">
      <span className="h-[7px] w-[7px] rounded-full" style={{ border: '1.25px solid var(--fa)' }} />
    </span>
  );
}

const GRID = 'grid grid-cols-[minmax(0,1fr)_84px_84px_84px] items-center gap-x-2';

/** The way of a plan from the idea to the result, on top of its chat. Opens to one row for each job. */
export function PlanProgress({ plan, bots }: { plan: Orchestration; bots: readonly Bot[] }) {
  const [open, setOpen] = useState(false);
  const total = plan.subtasks.length;
  const allBots = botsOfPlan(plan, bots);
  // The same reason for several jobs is said once.
  const skipped = [
    ...new Set(
      plan.subtasks.flatMap(({ checks }) =>
        [
          checks?.tests?.state === 'skipped' && `Tests: ${checks.tests.note}`,
          checks?.review?.state === 'skipped' && `Review: ${checks.review.note}`,
        ].filter((note) => note !== false),
      ),
    ),
  ];
  // Who reads this wants to know whether the tests keep up with the code.
  const testFiles = plan.subtasks.reduce((sum, job) => sum + (job.checks?.testFiles ?? 0), 0);
  const withoutTests = plan.subtasks.filter(
    ({ checks }) => checks?.testFiles === 0 && checks.tests?.state === 'passed',
  );
  // Jobs that changed nothing have no checks and no part in this.
  const checked = plan.subtasks.filter((job) => job.checks);
  const worksTogether =
    plan.status === 'completed' && checked.length > 1 && checked.every((job) => job.checks?.together);
  return (
    <div className="shrink-0 border-b" style={{ borderColor: 'var(--ln)' }}>
      <div className="mx-auto w-full max-w-[808px] px-6">
        <button
          type="button"
          aria-expanded={open}
          aria-label="Progress of the plan"
          onClick={() => setOpen(!open)}
          className="flex h-[40px] w-full items-center gap-2.5 text-[13px]"
        >
          {stagesOfPlan(plan).map(({ id, label, state, count }, index) => (
            <React.Fragment key={id}>
              {index > 0 && <span className="h-px min-w-2 flex-1" style={{ backgroundColor: 'var(--l2)' }} />}
              <span className="flex shrink-0 items-center gap-1.5" title={WORDS[state]}>
                <StageIcon state={state} />
                <span style={{ color: state === 'open' || state === 'skipped' ? 'var(--mu)' : 'var(--ink)' }}>
                  {label}
                </span>
                {count !== undefined && state !== 'skipped' && (
                  <span className="tabular-nums" style={{ color: 'var(--mu)' }}>
                    {count}/{total}
                  </span>
                )}
              </span>
            </React.Fragment>
          ))}
          <ChevronRight
            size={14}
            strokeWidth={1.7}
            aria-hidden="true"
            className={`ml-1 shrink-0 transition-transform duration-150 ${open ? 'rotate-90' : ''}`}
            style={{ color: 'var(--fa)' }}
          />
        </button>
        <Collapse open={open}>
          <div className="max-h-[38vh] overflow-y-auto pt-1 pb-3 text-[13px]">
            <div className={`${GRID} h-6 text-[12px]`} style={{ color: 'var(--mu)' }}>
              <span />
              <span>Build</span>
              <span>Test</span>
              <span>Review</span>
            </div>
            <ul>
              {plan.subtasks.map((job) => {
                const stages = stagesOf(job);
                const bot = allBots.find((b) => b.id === job.botId);
                return (
                  <li key={job.id} className={`${GRID} h-8`}>
                    <span className="flex min-w-0 items-center gap-2">
                      {bot && <BotAvatar avatar={bot.avatar} size={20} mood="open" />}
                      <span className="truncate" style={{ color: 'var(--ink)' }}>
                        {job.title}
                      </span>
                    </span>
                    {(['build', 'test', 'review'] as const).map((id) => (
                      <span key={id} className="flex items-center gap-1.5" style={{ color: 'var(--mu)' }}>
                        <StageIcon state={stages[id]} />
                        <span>{id === 'build' && stages[id] === 'done' ? 'Done' : WORDS[stages[id]]}</span>
                      </span>
                    ))}
                  </li>
                );
              })}
            </ul>
            {worksTogether && (
              <p className="mt-1 text-[12px]" style={{ color: 'var(--mu)' }}>
                The tests also pass with the work of all jobs together.
              </p>
            )}
            {testFiles > 0 && (
              <p className="mt-1 text-[12px]" style={{ color: 'var(--mu)' }}>
                {testFiles} test {testFiles === 1 ? 'file' : 'files'} added or changed.
              </p>
            )}
            {withoutTests.length > 0 && (
              <p className="mt-1 text-[12px]" style={{ color: 'var(--mu)' }}>
                Changed code without a new test: {withoutTests.map((job) => job.title).join(', ')}
              </p>
            )}
            {skipped.map((note) => (
              <p key={note} className="mt-1 text-[12px]" style={{ color: 'var(--mu)' }}>
                {note}
              </p>
            ))}
          </div>
        </Collapse>
      </div>
    </div>
  );
}

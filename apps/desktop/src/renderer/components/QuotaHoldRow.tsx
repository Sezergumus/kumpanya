import React, { useState } from 'react';
import { Gauge } from 'lucide-react';
import { PROVIDER_SHORT_LABELS, type LowQuota, type Orchestration } from '@kumpanya/protocol';
import { Button } from './Button';
import { formatReset } from './QuotaHintRow';

/** Says why the next jobs of a plan do not start, above its message box. */
export function QuotaHoldRow({
  plan,
  hold,
  onGoOn,
}: {
  plan: Orchestration;
  hold: LowQuota;
  onGoOn: () => Promise<void>;
}) {
  const [isBusy, setIsBusy] = useState(false);
  const name = PROVIDER_SHORT_LABELS[hold.provider];
  const waiting = plan.subtasks.filter(
    (s) => s.status === 'pending' && s.provider === hold.provider,
  ).length;
  const isRunning = plan.subtasks.some((s) => s.status === 'running');
  return (
    <div
      role="note"
      className="kumpanya-glass mb-1.5 flex items-center gap-2.5 rounded-[8px] py-1 pr-1 pl-3 text-[13px]"
      style={{ color: 'var(--mu)' }}
    >
      <Gauge size={14} strokeWidth={1.7} className="shrink-0" style={{ color: 'var(--am)' }} />
      <span className="min-w-0 flex-1">
        {hold.left > 0 ? `${name} has ${hold.left}% left` : `${name} is used up`}
        {formatReset(hold.resetsAt)}. {isRunning && 'Running jobs finish, '}
        {isRunning ? '' : 'Until you go on, '}
        {waiting === 1 ? '1 job waits.' : `${waiting} jobs wait.`}
      </span>
      <Button
        size="sm"
        className="shrink-0"
        disabled={isBusy}
        onClick={() => {
          setIsBusy(true);
          void onGoOn().finally(() => setIsBusy(false));
        }}
      >
        Go on
      </Button>
    </div>
  );
}

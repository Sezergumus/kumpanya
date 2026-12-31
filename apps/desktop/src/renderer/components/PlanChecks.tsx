import React, { useId } from 'react';
import { ListChecks } from 'lucide-react';
import type { ProjectChecks } from '@kumpanya/protocol';
import { Button } from './Button';

export function Command({
  label,
  hint,
  value,
  onChange,
}: {
  label: string;
  hint: string;
  value: string;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="flex items-center gap-3">
      <label htmlFor={id} className="w-[88px] shrink-0 text-[13px]" style={{ color: 'var(--mu)' }}>
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={hint}
        spellCheck={false}
        className="no-ligatures h-8 min-w-0 flex-1 rounded-[8px] border px-2.5 font-mono text-[12px] outline-none placeholder:font-sans placeholder:text-[var(--fa)] focus:border-[var(--ac)]"
        style={{ backgroundColor: 'var(--in)', borderColor: 'var(--l2)', color: 'var(--ink)' }}
      />
    </div>
  );
}

/** What happens to the work of each job before it joins the result. */
export function PlanChecks({
  checks,
  isNew,
  isEditing,
  reviews,
  addsTests,
  onAddTests,
  onEdit,
  onChange,
}: {
  checks: ProjectChecks;
  /** The commands are a guess that the user has not seen before. */
  isNew: boolean;
  isEditing: boolean;
  reviews: boolean;
  /** The first job of this plan sets the tests up. */
  addsTests: boolean;
  /** Asks the planner for such a job. */
  onAddTests: () => void;
  onEdit: () => void;
  onChange: (checks: ProjectChecks) => void;
}) {
  const review = reviews ? 'a review by another CLI' : '';
  const isOpen = isEditing || (isNew && checks.test !== '');
  return (
    <div className="mt-4 flex gap-2 text-[13px] leading-[1.5]" style={{ color: 'var(--ink)' }}>
      <ListChecks size={16} strokeWidth={1.7} className="mt-[3px] shrink-0" style={{ color: 'var(--mu)' }} />
      <div className="min-w-0 flex-1">
        {isOpen ? (
          <>
            <p>
              {isNew
                ? 'Kumpanya runs these commands after each job. Check them once for this project.'
                : 'After each job'}
              {review && !isNew && `, before ${review}`}
            </p>
            <div className="mt-2 max-w-[560px] space-y-2">
              <Command
                label="Test"
                hint="Empty: no tests"
                value={checks.test}
                onChange={(test) => onChange({ ...checks, test })}
              />
              <Command
                label="Before it"
                hint="Runs once in each new folder, such as pnpm install"
                value={checks.setup}
                onChange={(setup) => onChange({ ...checks, setup })}
              />
            </div>
          </>
        ) : addsTests && !checks.test ? (
          <p>
            The first job sets up tests. Kumpanya then runs them after each job
            {review && `, before ${review}`}.
          </p>
        ) : (
          <>
          <p className="flex flex-wrap items-center gap-x-1.5">
            <span>After each job:</span>
            {checks.test ? (
              <code className="no-ligatures font-mono text-[12px]">{checks.test}</code>
            ) : (
              <span>no tests</span>
            )}
            {review && <span>and {review}</span>}
            <Button variant="ghost" size="sm" onClick={onEdit}>
              Change
            </Button>
          </p>
          {!checks.test && (
            <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5" style={{ color: 'var(--mu)' }}>
              <span>This project has no tests, so mistakes are easier to miss.</span>
              <Button size="sm" title="The planner makes the plan again with a job for it" onClick={onAddTests}>
                Write tests first
              </Button>
            </div>
          )}
          </>
        )}
      </div>
    </div>
  );
}

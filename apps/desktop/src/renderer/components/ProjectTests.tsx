import React, { useEffect, useState } from 'react';
import type { Project, ProjectChecks } from '@kumpanya/protocol';
import { Button } from './Button';
import { Command } from './PlanChecks';
import { Select } from './Select';
import { Switch } from './Switch';

type ChecksGuess = ProjectChecks & { reason?: string };

export interface TestsDraft extends ProjectChecks {
  grow: boolean;
}

/** How each project is tested. Changes wait for the Save button of the settings. */
export function ProjectTests({
  projects,
  initialId,
  drafts,
  onChange,
  onSuggest,
  onWriteTests,
}: {
  projects: readonly Project[];
  initialId: string | null;
  drafts: Readonly<Record<string, TestsDraft>>;
  onChange: (projectId: string, draft: TestsDraft) => void;
  onSuggest: (projectId: string) => Promise<ChecksGuess | null>;
  onWriteTests: (projectId: string) => void;
}) {
  const [id, setId] = useState(initialId ?? projects[0]?.id ?? '');
  const [found, setFound] = useState<Record<string, ChecksGuess | null>>({});
  const project = projects.find((p) => p.id === id);

  useEffect(() => {
    if (!id) return;
    let active = true;
    const keep = (checks: ChecksGuess | null) =>
      active && setFound((prev) => ({ ...prev, [id]: checks }));
    onSuggest(id).then(keep, () => keep(null));
    return () => {
      active = false;
    };
    // The guess is made once for each project that is picked.
  }, [id]);

  if (!project) {
    return (
      <p className="text-[13px]" style={{ color: 'var(--mu)' }}>
        Open a project first.
      </p>
    );
  }

  const guess = found[id];
  const draft = drafts[id] ?? {
    test: project.checks?.test ?? '',
    setup: project.checks?.setup ?? guess?.setup ?? '',
    grow: project.growTests !== false,
  };
  const change = (patch: Partial<TestsDraft>) => onChange(id, { ...draft, ...patch });
  const hasNone = draft.test === '' && guess !== undefined && !guess?.test;

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between gap-4">
        <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
          Project
        </div>
        <Select
          ariaLabel="Project"
          size="md"
          minMenuWidth={200}
          value={id}
          onChange={setId}
          options={projects.map((p) => ({ value: p.id, label: p.name }))}
        />
      </div>

      <div className="border-t" style={{ borderColor: 'var(--ln)' }} />

      <div>
        <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
          Commands
        </div>
        <div className="mt-0.5 mb-3 text-[12px]" style={{ color: 'var(--mu)' }}>
          Kumpanya runs them on the work of every job in a plan. Any command that ends by itself works.
        </div>
        <div className="space-y-2">
          <Command label="Test" hint="Empty: no tests" value={draft.test} onChange={(test) => change({ test })} />
          <Command
            label="Before it"
            hint="Runs once in each new folder, such as pnpm install"
            value={draft.setup}
            onChange={(setup) => change({ setup })}
          />
        </div>
        {guess === undefined && !draft.test && (
          <p role="status" className="mt-2 pl-[100px] text-[12px]" style={{ color: 'var(--mu)' }}>
            Looking at the project…
          </p>
        )}
        {guess?.test && guess.test !== draft.test && (
          <div className="mt-2 flex items-center gap-2 pl-[100px] text-[12px]" style={{ color: 'var(--mu)' }}>
            <span className="min-w-0 truncate">
              Found in the project: <code className="no-ligatures font-mono">{guess.test}</code>
            </span>
            <Button size="sm" className="shrink-0" onClick={() => change({ test: guess.test, setup: guess.setup })}>
              Use it
            </Button>
          </div>
        )}
        {guess?.reason && guess.test !== project.checks?.test && (
          <p className="mt-1 pl-[100px] text-[12px]" style={{ color: 'var(--mu)' }}>
            {guess.reason}
          </p>
        )}
        {hasNone && (
          <div className="mt-2 flex items-center gap-2 pl-[100px] text-[12px]" style={{ color: 'var(--mu)' }}>
            <span className="min-w-0 flex-1">No tests found in this project.</span>
            <Button size="sm" className="shrink-0" onClick={() => onWriteTests(id)}>
              Let a bot write them
            </Button>
          </div>
        )}
      </div>

      <div className="border-t" style={{ borderColor: 'var(--ln)' }} />

      <div className="flex items-center justify-between gap-4">
        <div>
          <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
            Tests grow with the project
          </div>
          <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
            Bots add tests for what they build, and a review reports what has none. Only in projects with tests.
          </div>
        </div>
        <Switch label="Tests grow with the project" checked={draft.grow} onChange={(grow) => change({ grow })} />
      </div>
    </div>
  );
}

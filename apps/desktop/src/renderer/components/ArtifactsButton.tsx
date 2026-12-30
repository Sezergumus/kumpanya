import React, { useMemo, useState } from 'react';
import { Shapes } from 'lucide-react';
import type { Artifact, Project, Task } from '@kumpanya/protocol';
import { nameOf } from '../lib/fileLinks';
import { formatCompactAge } from '../lib/time';
import { FileIcon } from './FileIcon';
import { FooterPopover } from './FooterPopover';

const MAX_ROWS = 200;

/** Everything the bots made, over all tasks, newest first. */
export function ArtifactsButton({
  tasks,
  projects,
  onOpen,
}: {
  tasks: readonly Task[];
  projects: readonly Project[];
  onOpen: (taskId: string, path: string) => void;
}) {
  const [query, setQuery] = useState('');
  const all = useMemo(
    () =>
      tasks
        .flatMap((task) => (task.artifacts ?? []).map((artifact) => ({ task, artifact })))
        .sort((a, b) => b.artifact.at.localeCompare(a.artifact.at)),
    [tasks],
  );
  const words = query.trim().toLowerCase();
  const shown = all
    .filter(({ task, artifact }) => `${artifact.path} ${task.title}`.toLowerCase().includes(words))
    .slice(0, MAX_ROWS);

  return (
    <FooterPopover
      icon={<Shapes size={16} strokeWidth={1.7} />}
      label="Artifacts"
      width={344}
      onOpen={() => setQuery('')}
    >
      {(close) => (
        <>
          <div className="flex h-[26px] items-center gap-1.5 pt-0.5" style={{ color: 'var(--mu)' }}>
            <span>Artifacts</span>
            {all.length > 0 && (
              <span className="tabular-nums" style={{ color: 'var(--fa)' }}>
                {all.length}
              </span>
            )}
          </div>
          {all.length === 0 ? (
            <p className="mt-1.5 text-[12.5px]" style={{ color: 'var(--fa)' }}>
              Nothing here yet. Pages, documents and pictures your bots make are collected here.
            </p>
          ) : (
            <input
              type="text"
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Search artifacts"
              placeholder="Search by file or task"
              className="mt-1.5 h-[30px] w-full rounded-[7px] border px-2.5 text-[13px] outline-none placeholder:text-[var(--fa)] focus:border-[var(--ac)]"
              style={{ backgroundColor: 'var(--in)', borderColor: 'var(--l2)', color: 'var(--ink)' }}
            />
          )}
          {all.length > 0 && shown.length === 0 && (
            <p className="mt-2 text-[12.5px]" style={{ color: 'var(--mu)' }}>
              No artifact matches.
            </p>
          )}
          <div className="-mx-1.5 mt-1.5 max-h-[min(420px,calc(100vh-170px))] overflow-y-auto">
            {shown.map(({ task, artifact }) => (
              <ArtifactRow
                key={`${task.id}:${artifact.path}`}
                artifact={artifact}
                detail={[projects.find((p) => p.id === task.projectId)?.name, task.title]
                  .filter(Boolean)
                  .join(', ')}
                onOpen={() => {
                  onOpen(task.id, artifact.path);
                  close();
                }}
              />
            ))}
          </div>
        </>
      )}
    </FooterPopover>
  );
}

/** Artifacts of one task, in the overview of its side panel. */
export function ArtifactSection({
  artifacts,
  onOpen,
}: {
  artifacts: readonly Artifact[];
  onOpen: (path: string) => void;
}) {
  if (artifacts.length === 0) return null;
  return (
    <section aria-label="Artifacts" className="mt-3.5 shrink-0 px-2">
      <h3
        className="mb-0.5 flex h-[28px] items-center px-1.5 text-[13.5px] font-[550]"
        style={{ color: 'var(--ink)' }}
      >
        Artifacts
      </h3>
      <div className="max-h-[232px] overflow-y-auto">
        {artifacts.map((artifact) => (
          <ArtifactRow key={artifact.path} artifact={artifact} onOpen={() => onOpen(artifact.path)} />
        ))}
      </div>
    </section>
  );
}

function ArtifactRow({
  artifact,
  detail,
  onOpen,
}: {
  artifact: Artifact;
  detail?: string;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      title={artifact.path}
      onClick={onOpen}
      className="grid w-full grid-cols-[18px_1fr_auto] items-center gap-x-2 gap-y-[1px] rounded-[7px] px-1.5 py-[6px] text-left text-[13px] transition-colors hover:bg-[var(--hv)]"
    >
      <span className="grid place-items-center" style={{ color: 'var(--mu)' }}>
        <FileIcon path={artifact.path} size={15} />
      </span>
      <span className="truncate font-medium" style={{ color: 'var(--ink)' }}>
        {nameOf(artifact.path)}
      </span>
      <span className="tabular-nums text-[12px]" style={{ color: 'var(--fa)' }}>
        {formatCompactAge(artifact.at)}
      </span>
      {detail && (
        <span className="col-start-2 truncate text-[12px]" style={{ color: 'var(--mu)' }}>
          {detail}
        </span>
      )}
    </button>
  );
}

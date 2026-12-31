import React from 'react';
import type { Artifact } from '@kumpanya/protocol';
import { nameOf } from '../lib/fileLinks';
import { formatCompactAge } from '../lib/time';
import { FileIcon } from './FileIcon';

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
    <section aria-label="Artifacts" className="mt-4 shrink-0 px-2">
      <h3
        className="mb-0.5 flex h-7 items-center px-2 text-[13px] font-[550]"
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
  onOpen,
}: {
  artifact: Artifact;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      title={artifact.path}
      onClick={onOpen}
      className="grid min-h-8 w-full grid-cols-[16px_1fr_auto] items-center gap-x-2.5 gap-y-0.5 rounded-[8px] px-2 py-1.5 text-left text-[13px] transition-colors hover:bg-[var(--hv)]"
    >
      <span className="grid place-items-center" style={{ color: 'var(--mu)' }}>
        <FileIcon path={artifact.path} size={16} />
      </span>
      <span className="truncate font-medium" style={{ color: 'var(--ink)' }}>
        {nameOf(artifact.path)}
      </span>
      <span className="tabular-nums text-[12px]" style={{ color: 'var(--fa)' }}>
        {formatCompactAge(artifact.at)}
      </span>
    </button>
  );
}

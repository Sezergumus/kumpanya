import React, { useState } from 'react';
import {
  ArrowRight,
  FolderOpen,
  GitBranch,
  CornerDownLeft,
  ChevronDown,
  MessageSquare,
} from 'lucide-react';
import {
  PERMISSION_MODE_DESCRIPTIONS,
  PERMISSION_MODE_LABELS,
  PERMISSION_MODE_ORDER,
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  PROVIDER_SHORT_LABELS,
  type DetectedCli,
  type PermissionMode,
  type ProviderId,
} from '@stave/protocol';
import { BrandMark } from './BrandMark';
import { formatShortcut } from '../lib/shortcuts';
import type { StavePlatform } from '../env';

import { ModelSelector } from './ModelSelector';

interface NoProjectEmptyStateProps {
  clis: DetectedCli[];
  canPickDirectory: boolean;
  onPickDirectory: () => void;
  onOpenPath: (path: string) => void;
  onStartChat: () => void;
  loading?: boolean;
  error?: string | null;
}

export function NoProjectEmptyState({
  clis,
  canPickDirectory,
  onPickDirectory,
  onOpenPath,
  onStartChat,
  loading,
  error,
}: NoProjectEmptyStateProps) {
  const [showPathInput, setShowPathInput] = useState(!canPickDirectory);
  const [manualPath, setManualPath] = useState('');

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = manualPath.trim();
    if (trimmed) {
      onOpenPath(trimmed);
    }
  };

  return (
    <div className="flex h-full w-full items-center justify-center px-6">
      <div className="w-full max-w-[420px]">
        <div className="mb-5">
          <BrandMark size={32} withWordmark />
        </div>
        <h1
          className="text-[22px] font-semibold tracking-[-0.025em] leading-[1.25]"
          style={{ color: 'var(--text-primary)' }}
        >
          Open a Git repository to begin
        </h1>
        <p className="mt-2 text-[14px] leading-[1.5]" style={{ color: 'var(--text-secondary)' }}>
          Run local coding CLIs in isolated worktrees and cross-verify their diffs.
        </p>

        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            disabled={loading}
            onClick={() => {
              if (canPickDirectory) {
                onPickDirectory();
              } else {
                setShowPathInput(true);
              }
            }}
            className="stave-press inline-flex h-9 items-center gap-2 rounded-[8px] px-4 text-[13px] font-medium text-white disabled:opacity-60"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <FolderOpen size={15} strokeWidth={1.6} />
            <span>Open repository…</span>
          </button>

          <button
            type="button"
            onClick={onStartChat}
            className="stave-press inline-flex h-9 items-center gap-2 rounded-[8px] border px-3.5 text-[13px] font-medium hover:bg-[var(--bg-hover)]"
            style={{
              backgroundColor: 'var(--bg-surface)',
              borderColor: 'var(--border)',
              color: 'var(--text-primary)',
            }}
          >
            <MessageSquare size={14} strokeWidth={1.6} />
            <span>Start a chat</span>
          </button>

          {canPickDirectory && (
            <button
              type="button"
              onClick={() => setShowPathInput((v) => !v)}
              className="stave-press inline-flex h-9 items-center rounded-[8px] border px-3 text-[13px] font-medium hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
            >
              Enter path
            </button>
          )}
        </div>

        {showPathInput && (
          <form onSubmit={handleSubmit} className="mt-3 flex items-center gap-2">
            <input
              type="text"
              value={manualPath}
              onChange={(e) => setManualPath(e.target.value)}
              placeholder="C:\path\to\repository"
              className="no-ligatures h-9 flex-1 rounded-[8px] border px-3 font-mono text-[12.5px] outline-none"
              style={{
                backgroundColor: 'var(--bg-surface)',
                borderColor: 'var(--border-strong)',
                color: 'var(--text-primary)',
              }}
            />
            <button
              type="submit"
              disabled={!manualPath.trim() || loading}
              className="stave-press inline-flex h-9 items-center gap-1 rounded-[8px] border px-3 text-[13px] font-medium hover:bg-[var(--bg-hover)] disabled:opacity-40"
              style={{ borderColor: 'var(--border)', color: 'var(--text-primary)' }}
            >
              <span>Open</span>
              <ArrowRight size={14} strokeWidth={1.6} />
            </button>
          </form>
        )}

        {error && (
          <p className="mt-3 text-[12.5px]" style={{ color: 'var(--status-error)' }}>
            {error}
          </p>
        )}

        <div
          className="mt-8 border-t pt-4"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div className="mb-2 text-[12px]" style={{ color: 'var(--text-muted)' }}>
            Detected local CLIs
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px]">
            {PROVIDER_ORDER.map((id) => {
              const cli = clis.find((c) => c.id === id);
              const installed = Boolean(cli?.installed);
              return (
                <span
                  key={id}
                  className="inline-flex items-center gap-1.5"
                  style={{ color: installed ? 'var(--text-secondary)' : 'var(--text-muted)' }}
                >
                  <span
                    className="inline-block h-[6px] w-[6px] rounded-full"
                    style={{
                      backgroundColor: installed ? 'var(--status-verified)' : 'transparent',
                      border: installed ? 'none' : '1px solid var(--status-idle)',
                    }}
                  />
                  <span>{PROVIDER_SHORT_LABELS[id]}</span>
                </span>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}

interface NewTaskEmptyStateProps {
  platform: StavePlatform;
  baseBranch: string;
  provider: ProviderId;
  model?: string;
  permissionMode: PermissionMode;
  useWorktree: boolean;
  clis: DetectedCli[];
  onRefreshClis?: () => void;
  onProviderChange: (p: ProviderId) => void;
  onModelChange: (model: string | null) => void;
  onPermissionChange: (mode: PermissionMode) => void;
  onWorktreeChange: (v: boolean) => void;
  onStartTask: (prompt: string) => void;
  busy?: boolean;
}

const STARTER_PROMPTS = [
  'Investigate a bug',
  'Implement a feature',
  'Review recent commits',
] as const;

export function NewTaskEmptyState({
  platform,
  baseBranch,
  provider,
  model,
  permissionMode,
  useWorktree,
  clis,
  onRefreshClis,
  onProviderChange,
  onModelChange,
  onPermissionChange,
  onWorktreeChange,
  onStartTask,
  busy,
}: NewTaskEmptyStateProps) {
  const [prompt, setPrompt] = useState('');
  const [providerOpen, setProviderOpen] = useState(false);
  const [permOpen, setPermOpen] = useState(false);

  const submit = () => {
    const trimmed = prompt.trim();
    if (!trimmed || busy) return;
    onStartTask(trimmed);
  };

  return (
    <div className="flex h-full w-full flex-col items-center justify-center px-6 pb-10">
      <div className="w-full max-w-[740px]">
        <div
          className="rounded-[12px] border"
          style={{
            backgroundColor: 'var(--bg-surface)',
            borderColor: 'var(--border)',
            boxShadow: 'var(--shadow-composer)',
          }}
        >
          <textarea
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                submit();
              }
            }}
            rows={4}
            autoFocus
            placeholder={`Describe a task for ${PROVIDER_LABELS[provider]}…`}
            className="w-full resize-none bg-transparent px-4 pt-4 pb-2 text-[14px] leading-[1.55] outline-none placeholder:text-[var(--text-muted)]"
            style={{ color: 'var(--text-primary)' }}
          />

          <div
            className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {/* CLI selector */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setProviderOpen((v) => !v)}
                  className="stave-press inline-flex h-7 items-center gap-1 rounded-[6px] px-2 text-[12px] font-medium hover:bg-[var(--bg-hover)]"
                  style={{ color: 'var(--text-primary)' }}
                >
                  <span>{PROVIDER_LABELS[provider]}</span>
                  <ChevronDown size={12} strokeWidth={1.6} style={{ color: 'var(--text-muted)' }} />
                </button>
                {providerOpen && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setProviderOpen(false)} />
                    <div
                      className="stave-popover-up absolute bottom-full left-0 z-30 mb-1.5 w-48 rounded-[8px] border p-1"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border)',
                        boxShadow: 'var(--shadow-popover)',
                      }}
                    >
                      {PROVIDER_ORDER.map((id) => {
                        const info = clis.find((c) => c.id === id);
                        const installed = Boolean(info?.installed);
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              onProviderChange(id);
                              setProviderOpen(false);
                            }}
                            className="flex w-full items-center justify-between rounded-[6px] px-2.5 py-1.5 text-left text-[12.5px] hover:bg-[var(--bg-hover)]"
                            style={{
                              color:
                                id === provider
                                  ? 'var(--accent)'
                                  : installed
                                    ? 'var(--text-primary)'
                                    : 'var(--text-muted)',
                            }}
                          >
                            <span className={id === provider ? 'font-medium' : ''}>
                              {PROVIDER_LABELS[id]}
                            </span>
                            <span className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                              {installed ? 'Ready' : 'Missing'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}
              </div>

              {/* Model selector */}
              <ModelSelector
                provider={provider}
                clis={clis}
                value={model}
                onChange={onModelChange}
                onRefreshModels={onRefreshClis}
                placement="up"
              />

              <span className="text-[12px]" style={{ color: 'var(--border-strong)' }}>
                |
              </span>

              {/* 3-level Permission selector */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setPermOpen((v) => !v)}
                  title={PERMISSION_MODE_DESCRIPTIONS[permissionMode]}
                  className="stave-press inline-flex h-7 items-center gap-1 rounded-[6px] px-2 text-[12px] font-medium hover:bg-[var(--bg-hover)]"
                  style={{
                    color:
                      permissionMode === 'turbo'
                        ? 'var(--status-waiting)'
                        : permissionMode === 'plan'
                          ? 'var(--verify-accent)'
                          : 'var(--text-secondary)',
                  }}
                >
                  <span>{PERMISSION_MODE_LABELS[permissionMode]}</span>
                  <ChevronDown size={11.5} strokeWidth={1.6} style={{ color: 'var(--text-muted)' }} />
                </button>
                {permOpen && (
                  <>
                    <div className="fixed inset-0 z-20" onClick={() => setPermOpen(false)} />
                    <div
                      className="stave-popover-up absolute bottom-full left-0 z-30 mb-1.5 w-60 rounded-[8px] border p-1"
                      style={{
                        backgroundColor: 'var(--bg-surface)',
                        borderColor: 'var(--border)',
                        boxShadow: 'var(--shadow-popover)',
                      }}
                    >
                      {PERMISSION_MODE_ORDER.map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => {
                            onPermissionChange(mode);
                            setPermOpen(false);
                          }}
                          className="w-full rounded-[6px] px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                        >
                          <div
                            className="text-[12.5px] font-medium"
                            style={{
                              color: mode === permissionMode ? 'var(--accent)' : 'var(--text-primary)',
                            }}
                          >
                            {PERMISSION_MODE_LABELS[mode]}
                          </div>
                          <div className="text-[11px]" style={{ color: 'var(--text-muted)' }}>
                            {PERMISSION_MODE_DESCRIPTIONS[mode]}
                          </div>
                        </button>
                      ))}
                    </div>
                  </>
                )}
              </div>

              <span className="text-[12px]" style={{ color: 'var(--border-strong)' }}>
                |
              </span>

              <button
                type="button"
                onClick={() => onWorktreeChange(!useWorktree)}
                className="stave-press inline-flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[12px] hover:bg-[var(--bg-hover)]"
                style={{
                  color: useWorktree ? 'var(--accent)' : 'var(--text-secondary)',
                }}
              >
                <GitBranch size={12} strokeWidth={1.6} />
                <span>{useWorktree ? 'Isolated worktree' : 'Current repo'}</span>
              </button>

              <span
                className="no-ligatures font-mono text-[11.5px]"
                style={{ color: 'var(--text-muted)' }}
              >
                from {baseBranch}
              </span>
            </div>

            <div className="flex items-center gap-2">
              <span className="text-[11.5px]" style={{ color: 'var(--text-muted)' }}>
                {formatShortcut(platform, 'Mod+Enter')}
              </span>
              <button
                type="button"
                disabled={!prompt.trim() || busy}
                onClick={submit}
                className="stave-press inline-flex h-7 items-center gap-1 rounded-[6px] px-3 text-[12.5px] font-medium text-white disabled:opacity-40"
                style={{ backgroundColor: 'var(--accent)' }}
              >
                <span>Start</span>
                <CornerDownLeft size={12} strokeWidth={1.8} />
              </button>
            </div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
          {STARTER_PROMPTS.map((label) => (
            <button
              key={label}
              type="button"
              onClick={() => setPrompt(`${label}: `)}
              className="stave-press rounded-[7px] border px-3 py-1.5 text-[12.5px] hover:bg-[var(--bg-hover)]"
              style={{
                borderColor: 'var(--border)',
                color: 'var(--text-secondary)',
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export function EmptyDiffState({
  branchName,
  onReturnToStream,
}: {
  branchName: string;
  onReturnToStream: () => void;
}) {
  return (
    <div className="flex h-full w-full flex-col items-center justify-center px-6 text-center">
      <p className="text-[14px]" style={{ color: 'var(--text-secondary)' }}>
        No file changes in{' '}
        <span className="no-ligatures font-mono text-[13px]" style={{ color: 'var(--text-primary)' }}>
          {branchName}
        </span>{' '}
        yet.
      </p>
      <button
        type="button"
        onClick={onReturnToStream}
        className="stave-press mt-3 inline-flex h-8 items-center rounded-[7px] border px-3 text-[12.5px] font-medium hover:bg-[var(--bg-hover)]"
        style={{ borderColor: 'var(--border)', color: 'var(--text-primary)' }}
      >
        Return to Stream
      </button>
    </div>
  );
}

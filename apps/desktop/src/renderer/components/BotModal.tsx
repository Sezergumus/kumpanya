import React, { useEffect, useState } from 'react';
import { Trash2, X } from 'lucide-react';
import {
  PERMISSION_MODE_DESCRIPTIONS,
  PERMISSION_MODE_LABELS,
  PERMISSION_MODE_ORDER,
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  type Bot,
  type DetectedCli,
  type PermissionMode,
  type Project,
  type ProviderId,
} from '@stave/protocol';

import { ModelSelector } from './ModelSelector';

interface BotTemplate {
  id: 'blank' | 'reviewer' | 'research';
  label: string;
  name: string;
  role: string;
  permissionMode: PermissionMode;
  instructions: string;
}

const BOT_TEMPLATES: readonly BotTemplate[] = [
  {
    id: 'blank',
    label: 'Blank',
    name: '',
    role: '',
    permissionMode: 'plan',
    instructions: '',
  },
  {
    id: 'reviewer',
    label: 'Commit Reviewer',
    name: 'Commit Reviewer',
    role: 'Independent code reviewer',
    permissionMode: 'plan',
    instructions: [
      'You are an independent, strict read-only code reviewer.',
      'Focus on correctness bugs, unhandled edge cases, regressions, and security issues.',
      'Reference exact file paths and line numbers. Be direct and concise.',
      'Do not modify files unless explicitly asked in a separate workspace task.',
    ].join('\n'),
  },
  {
    id: 'research',
    label: 'Research Assistant',
    name: 'Research Assistant',
    role: 'Technical notes & exploration',
    permissionMode: 'plan',
    instructions: [
      'You are a concise technical research partner.',
      'Compare options with clear trade-offs, call out assumptions, and give one concrete recommendation.',
      'Avoid hype and keep answers scannable.',
    ].join('\n'),
  },
];

export interface BotFormValues {
  name: string;
  role: string;
  instructions: string;
  provider: ProviderId;
  model: string | null;
  permissionMode: PermissionMode;
  projectId: string | null;
}

interface BotModalProps {
  open: boolean;
  editingBot: Bot | null;
  projects: Project[];
  clis: DetectedCli[];
  defaultProvider: ProviderId;
  onClose: () => void;
  onSave: (values: BotFormValues, botId?: string) => Promise<void>;
  onDelete?: (botId: string) => Promise<void>;
}

export function BotModal({
  open,
  editingBot,
  projects,
  clis,
  defaultProvider,
  onClose,
  onSave,
  onDelete,
}: BotModalProps) {
  const [name, setName] = useState('');
  const [role, setRole] = useState('');
  const [instructions, setInstructions] = useState('');
  const [provider, setProvider] = useState<ProviderId>(defaultProvider);
  const [model, setModel] = useState<string | null>(null);
  const [permissionMode, setPermissionMode] = useState<PermissionMode>('plan');
  const [projectId, setProjectId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    setConfirmDelete(false);
    if (editingBot) {
      setName(editingBot.name);
      setRole(editingBot.role);
      setInstructions(editingBot.instructions);
      setProvider(editingBot.provider);
      setModel(editingBot.model ?? null);
      setPermissionMode(editingBot.permissionMode);
      setProjectId(editingBot.projectId);
    } else {
      setName('');
      setRole('');
      setInstructions('');
      setProvider(defaultProvider);
      setModel(null);
      setPermissionMode('plan');
      setProjectId(null);
    }
  }, [open, editingBot, defaultProvider]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const applyTemplate = (tpl: BotTemplate) => {
    setName(tpl.name);
    setRole(tpl.role);
    setPermissionMode(tpl.permissionMode);
    setInstructions(tpl.instructions);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      setError('Bot name is required.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onSave(
        {
          name: trimmedName,
          role: role.trim(),
          instructions,
          provider,
          model,
          permissionMode,
          projectId,
        },
        editingBot?.id,
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save bot');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async () => {
    if (!editingBot || !onDelete) return;
    if (!confirmDelete) {
      setConfirmDelete(true);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      await onDelete(editingBot.id);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete bot');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--backdrop)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="stave-modal flex max-h-[88vh] w-full max-w-[540px] flex-col overflow-hidden rounded-[12px] border"
        style={{
          backgroundColor: 'var(--bg-surface)',
          borderColor: 'var(--border)',
          boxShadow: 'var(--shadow-popover)',
        }}
      >
        <div
          className="flex h-[50px] shrink-0 items-center justify-between border-b px-5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <h2 className="text-[14px] font-semibold" style={{ color: 'var(--text-primary)' }}>
            {editingBot ? `Edit bot · ${editingBot.name}` : 'New local bot'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close bot modal"
            className="stave-press inline-flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X size={15} strokeWidth={1.6} />
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-5 py-4">
          {!editingBot && (
            <div>
              <div className="mb-1.5 text-[12px] font-medium" style={{ color: 'var(--text-muted)' }}>
                Starter template
              </div>
              <div className="flex flex-wrap gap-1.5">
                {BOT_TEMPLATES.map((tpl) => (
                  <button
                    key={tpl.id}
                    type="button"
                    onClick={() => applyTemplate(tpl)}
                    className="stave-press rounded-[6px] border px-2.5 py-1 text-[12px] font-medium hover:bg-[var(--bg-hover)]"
                    style={{
                      borderColor: 'var(--border)',
                      color: 'var(--text-secondary)',
                    }}
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="bot-name"
                className="mb-1 block text-[12px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Name
              </label>
              <input
                id="bot-name"
                type="text"
                autoFocus
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Commit Reviewer"
                className="h-9 w-full rounded-[7px] border px-3 text-[13px] outline-none focus:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>

            <div>
              <label
                htmlFor="bot-role"
                className="mb-1 block text-[12px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Role
              </label>
              <input
                id="bot-role"
                type="text"
                value={role}
                onChange={(e) => setRole(e.target.value)}
                placeholder="Code review specialist"
                className="h-9 w-full rounded-[7px] border px-3 text-[13px] outline-none focus:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div>
              <label
                htmlFor="bot-cli"
                className="mb-1 block text-[12px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                CLI provider
              </label>
              <select
                id="bot-cli"
                value={provider}
                onChange={(e) => {
                  setProvider(e.target.value as ProviderId);
                  setModel(null);
                }}
                className="h-9 w-full rounded-[7px] border px-2.5 text-[13px] outline-none focus:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                {PROVIDER_ORDER.map((id) => {
                  const installed = clis.some((c) => c.id === id && c.installed);
                  return (
                    <option key={id} value={id}>
                      {PROVIDER_LABELS[id]}
                      {installed ? '' : ' (missing)'}
                    </option>
                  );
                })}
              </select>
            </div>

            <div>
              <div className="mb-1 text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
                Model
              </div>
              <ModelSelector
                provider={provider}
                clis={clis}
                value={model ?? undefined}
                onChange={setModel}
                placement="down"
                compact={false}
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3">
            <div>
              <label
                htmlFor="bot-repo"
                className="mb-1 block text-[12px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Bound repository
              </label>
              <select
                id="bot-repo"
                value={projectId ?? ''}
                onChange={(e) => setProjectId(e.target.value || null)}
                className="h-9 w-full rounded-[7px] border px-2.5 text-[13px] outline-none focus:border-[var(--accent)]"
                style={{
                  backgroundColor: 'var(--bg-canvas)',
                  borderColor: 'var(--border)',
                  color: 'var(--text-primary)',
                }}
              >
                <option value="">None (no project)</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="mb-1.5 text-[12px] font-medium" style={{ color: 'var(--text-secondary)' }}>
              Permission mode
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {PERMISSION_MODE_ORDER.map((mode) => {
                const active = permissionMode === mode;
                return (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => setPermissionMode(mode)}
                    title={PERMISSION_MODE_DESCRIPTIONS[mode]}
                    className="stave-press rounded-[7px] border px-2.5 py-2 text-left"
                    style={{
                      backgroundColor: active ? 'var(--accent-subtle)' : 'var(--bg-canvas)',
                      borderColor: active ? 'var(--accent)' : 'var(--border)',
                      color: active ? 'var(--accent)' : 'var(--text-primary)',
                    }}
                  >
                    <div className="text-[12.5px] font-medium">{PERMISSION_MODE_LABELS[mode]}</div>
                    <div
                      className="mt-0.5 line-clamp-1 text-[11px]"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {mode === 'plan'
                        ? 'Read-only'
                        : mode === 'auto'
                          ? 'File edits'
                          : 'Full auto'}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="mb-1 flex items-center justify-between">
              <label
                htmlFor="bot-instructions"
                className="text-[12px] font-medium"
                style={{ color: 'var(--text-secondary)' }}
              >
                Instructions
              </label>
              <span className="no-ligatures font-mono text-[11px]" style={{ color: 'var(--text-muted)' }}>
                ~/.stave/bots/{editingBot ? editingBot.slug : '<slug>'}/BOT.md
              </span>
            </div>
            <textarea
              id="bot-instructions"
              rows={6}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="Write persistent instructions for this bot…"
              className="w-full resize-y rounded-[7px] border px-3 py-2.5 font-mono text-[12px] leading-[1.55] outline-none focus:border-[var(--accent)]"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {error && (
            <p className="text-[12.5px]" style={{ color: 'var(--status-error)' }}>
              {error}
            </p>
          )}
        </div>

        <div
          className="flex h-[54px] shrink-0 items-center justify-between border-t px-5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <div>
            {editingBot && onDelete && (
              <button
                type="button"
                disabled={saving}
                onClick={() => void handleDelete()}
                className="stave-press inline-flex h-8 items-center gap-1.5 rounded-[7px] px-2.5 text-[12.5px] font-medium hover:bg-[var(--diff-del-bg)] disabled:opacity-50"
                style={{ color: 'var(--status-error)' }}
              >
                <Trash2 size={13} strokeWidth={1.6} />
                <span>{confirmDelete ? 'Confirm delete' : 'Delete bot'}</span>
              </button>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="stave-press h-8 rounded-[7px] border px-3 text-[12.5px] font-medium hover:bg-[var(--bg-hover)]"
              style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="stave-press h-8 rounded-[7px] px-3.5 text-[12.5px] font-medium text-white disabled:opacity-45"
              style={{ backgroundColor: 'var(--accent)' }}
            >
              {saving ? 'Saving…' : editingBot ? 'Save changes' : 'Create bot'}
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

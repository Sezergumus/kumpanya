import React, { useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import {
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  type AppSettings,
  type DetectedCli,
  type ProviderId,
} from '@pergel/protocol';

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  clis: DetectedCli[];
  onClose: () => void;
  onSave: (patch: Partial<AppSettings>) => Promise<void>;
  onRescanClis: () => void;
  rescanning?: boolean;
}

export function SettingsModal({
  open,
  settings,
  clis,
  onClose,
  onSave,
  onRescanClis,
  rescanning,
}: SettingsModalProps) {
  const [theme, setTheme] = useState<'light' | 'dark'>(settings.theme);
  const [defaultProvider, setDefaultProvider] = useState<ProviderId>(settings.defaultProvider);
  const [worktreeRoot, setWorktreeRoot] = useState(settings.worktreeRoot ?? '');
  const [cliOverrides, setCliOverrides] = useState<Partial<Record<ProviderId, string>>>({
    ...settings.cliOverrides,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) {
      setTheme(settings.theme);
      setDefaultProvider(settings.defaultProvider);
      setWorktreeRoot(settings.worktreeRoot ?? '');
      setCliOverrides({ ...settings.cliOverrides });
    }
  }, [open, settings]);

  if (!open) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      const cleanedOverrides: Record<string, string> = {};
      for (const id of PROVIDER_ORDER) {
        const val = cliOverrides[id]?.trim();
        if (val) cleanedOverrides[id] = val;
      }
      await onSave({
        theme,
        defaultProvider,
        worktreeRoot: worktreeRoot.trim() || undefined,
        cliOverrides: cleanedOverrides as Partial<Record<ProviderId, string>>,
      });
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-6"
      style={{ backgroundColor: 'var(--backdrop)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="flex max-h-[85vh] w-full max-w-[540px] flex-col overflow-hidden rounded-[12px] border"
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
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="pergel-press inline-flex h-7 w-7 items-center justify-center rounded-[6px] hover:bg-[var(--bg-hover)]"
            style={{ color: 'var(--text-secondary)' }}
          >
            <X size={15} strokeWidth={1.6} />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
          {/* Theme */}
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                Appearance
              </div>
              <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Chiaro light or Scuro dark
              </div>
            </div>
            <div
              className="inline-flex h-8 items-center rounded-[7px] border p-[2px]"
              style={{
                backgroundColor: 'var(--bg-subtle)',
                borderColor: 'var(--border-subtle)',
              }}
            >
              {(['light', 'dark'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTheme(t)}
                  className="h-full rounded-[5px] px-3 text-[12px] font-medium"
                  style={{
                    backgroundColor: theme === t ? 'var(--bg-surface)' : 'transparent',
                    color: theme === t ? 'var(--text-primary)' : 'var(--text-secondary)',
                  }}
                >
                  {t === 'light' ? 'Chiaro' : 'Scuro'}
                </button>
              ))}
            </div>
          </div>

          {/* Default CLI */}
          <div className="flex items-center justify-between">
            <div>
              <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                Default CLI
              </div>
              <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                Pre-selected when creating a new task
              </div>
            </div>
            <select
              value={defaultProvider}
              onChange={(e) => setDefaultProvider(e.target.value as ProviderId)}
              className="h-8 rounded-[7px] border px-2.5 text-[12.5px] outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border)',
                color: 'var(--text-primary)',
              }}
            >
              {PROVIDER_ORDER.map((id) => (
                <option key={id} value={id}>
                  {PROVIDER_LABELS[id]}
                </option>
              ))}
            </select>
          </div>

          {/* Worktree root */}
          <div>
            <label
              className="block text-[13px] font-medium"
              style={{ color: 'var(--text-primary)' }}
            >
              Worktree root directory
            </label>
            <div className="mt-0.5 text-[12px]" style={{ color: 'var(--text-muted)' }}>
              Optional custom folder for isolated task worktrees. Leave blank for default.
            </div>
            <input
              type="text"
              value={worktreeRoot}
              onChange={(e) => setWorktreeRoot(e.target.value)}
              placeholder="~/.pergel/worktrees"
              className="no-ligatures mt-2 h-8 w-full rounded-[7px] border px-2.5 font-mono text-[12px] outline-none"
              style={{
                backgroundColor: 'var(--bg-canvas)',
                borderColor: 'var(--border)',
                color: 'var(--text-primary)',
              }}
            />
          </div>

          {/* CLI binary overrides */}
          <div
            className="border-t pt-4"
            style={{ borderColor: 'var(--border-subtle)' }}
          >
            <div className="mb-3 flex items-center justify-between">
              <div>
                <div className="text-[13px] font-medium" style={{ color: 'var(--text-primary)' }}>
                  CLI binary paths
                </div>
                <div className="text-[12px]" style={{ color: 'var(--text-muted)' }}>
                  Override auto-detected executable locations if needed
                </div>
              </div>
              <button
                type="button"
                disabled={rescanning}
                onClick={onRescanClis}
                className="pergel-press inline-flex h-7 items-center gap-1 rounded-[6px] border px-2 text-[12px] hover:bg-[var(--bg-hover)] disabled:opacity-50"
                style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
              >
                <RefreshCw size={11.5} strokeWidth={1.6} />
                <span>{rescanning ? 'Scanning…' : 'Rescan'}</span>
              </button>
            </div>

            <div className="space-y-3">
              {PROVIDER_ORDER.map((id) => {
                const cli = clis.find((c) => c.id === id);
                return (
                  <div key={id}>
                    <div className="flex items-center justify-between text-[12px]">
                      <span className="font-medium" style={{ color: 'var(--text-primary)' }}>
                        {PROVIDER_LABELS[id]}
                      </span>
                      <span
                        className="tabular-nums text-[11px]"
                        style={{
                          color: cli?.installed ? 'var(--status-verified)' : 'var(--text-muted)',
                        }}
                      >
                        {cli?.installed
                          ? `${cli.version ?? 'Detected'} · ${
                              cli.modelsLoading
                                ? 'loading models…'
                                : `${cli.models.length} ${cli.models.length === 1 ? 'model' : 'models'}`
                            }`
                          : 'Not detected'}
                      </span>
                    </div>
                    <input
                      type="text"
                      value={cliOverrides[id] ?? ''}
                      onChange={(e) =>
                        setCliOverrides((prev) => ({ ...prev, [id]: e.target.value }))
                      }
                      placeholder={cli?.resolvedPath ?? `Auto-detect ${id}`}
                      className="no-ligatures mt-1 h-8 w-full rounded-[7px] border px-2.5 font-mono text-[11.5px] outline-none"
                      style={{
                        backgroundColor: 'var(--bg-canvas)',
                        borderColor: 'var(--border)',
                        color: 'var(--text-primary)',
                      }}
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <div
          className="flex h-[54px] shrink-0 items-center justify-end gap-2 border-t px-5"
          style={{ borderColor: 'var(--border-subtle)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="pergel-press inline-flex h-8 items-center rounded-[7px] border px-3 text-[12.5px] font-medium hover:bg-[var(--bg-hover)]"
            style={{ borderColor: 'var(--border)', color: 'var(--text-secondary)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="pergel-press inline-flex h-8 items-center rounded-[7px] px-4 text-[12.5px] font-medium text-white disabled:opacity-50"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>
      </div>
    </div>
  );
}

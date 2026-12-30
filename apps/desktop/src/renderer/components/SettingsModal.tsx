import React, { useEffect, useState } from 'react';
import { Check, FolderGit2, LayoutPanelLeft, Moon, SlidersHorizontal, Sun, Terminal, X } from 'lucide-react';
import {
  PROVIDER_LABELS,
  PROVIDER_ORDER,
  type AppSettings,
  type DetectedCli,
  type ProviderId,
  type UiPart,
} from '@kumpanya/protocol';
import { Button, IconButton } from './Button';
import { ProviderIcon } from './ProviderIcon';
import { RescanButton } from './RescanButton';
import { Select } from './Select';
import { Switch } from './Switch';

type SettingsTab = 'general' | 'layout' | 'workspace' | 'clis';

const LAYOUT_PARTS: ReadonlyArray<{ id: UiPart; label: string; hint: string }> = [
  { id: 'usageBar', label: 'Usage bar', hint: 'Remaining CLI limits at the bottom of the window' },
  { id: 'bots', label: 'Bots', hint: 'Bot list in the sidebar. Scheduled bots run even when hidden.' },
  { id: 'verify', label: 'AI review button', hint: 'Ask another CLI to check the changes' },
  { id: 'commitReview', label: 'Commit reviewer', hint: 'Commit icon next to each project' },
  { id: 'orchestrator', label: 'Orchestrator', hint: 'Plan one goal with several agents' },
];

interface SettingsModalProps {
  open: boolean;
  settings: AppSettings;
  clis: DetectedCli[];
  onClose: () => void;
  onSave: (patch: Partial<AppSettings>) => Promise<void>;
  onRescanClis: () => Promise<string | null>;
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
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [theme, setTheme] = useState<'light' | 'dark'>(settings.theme);
  const [defaultProvider, setDefaultProvider] = useState<ProviderId>(settings.defaultProvider);
  const [worktreeRoot, setWorktreeRoot] = useState(settings.worktreeRoot ?? '');
  const [cliOverrides, setCliOverrides] = useState<Partial<Record<ProviderId, string>>>({
    ...settings.cliOverrides,
  });
  const [notifications, setNotifications] = useState(settings.notifications);
  const [agentBrowser, setAgentBrowser] = useState(settings.agentBrowser);
  const [autoTitles, setAutoTitles] = useState(settings.autoTitles);
  const [hiddenParts, setHiddenParts] = useState(settings.hiddenParts);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setActiveTab('general');
    setSaved(false);
    setSaveError(null);
  }, [open]);

  // The check stays for a moment before the window closes.
  useEffect(() => {
    if (!open || !saved) return;
    const timer = window.setTimeout(onClose, 600);
    return () => window.clearTimeout(timer);
    // onClose is a new function on every render and must not restart the wait.
  }, [open, saved]);

  useEffect(() => {
    if (open) {
      setTheme(settings.theme);
      setDefaultProvider(settings.defaultProvider);
      setWorktreeRoot(settings.worktreeRoot ?? '');
      setCliOverrides({ ...settings.cliOverrides });
      setNotifications(settings.notifications);
      setAgentBrowser(settings.agentBrowser);
      setAutoTitles(settings.autoTitles);
      setHiddenParts(settings.hiddenParts);
    }
  }, [open, settings]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.defaultPrevented) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const readyCount = clis.filter((c) => c.installed).length;

  const handleSave = async () => {
    setSaving(true);
    setSaveError(null);
    try {
      // Empty strings tell the daemon to clear a previously saved value.
      const nextOverrides: Partial<Record<ProviderId, string>> = {};
      for (const id of PROVIDER_ORDER) {
        nextOverrides[id] = cliOverrides[id]?.trim() ?? '';
      }
      await onSave({
        theme,
        defaultProvider,
        worktreeRoot: worktreeRoot.trim(),
        cliOverrides: nextOverrides,
        notifications,
        agentBrowser,
        autoTitles,
        hiddenParts,
      });
      setSaved(true);
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSaving(false);
    }
  };

  const tabs: ReadonlyArray<{
    id: SettingsTab;
    label: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    { id: 'general', label: 'General', icon: <SlidersHorizontal size={13.5} strokeWidth={1.7} /> },
    { id: 'layout', label: 'Layout', icon: <LayoutPanelLeft size={13.5} strokeWidth={1.7} /> },
    { id: 'workspace', label: 'Workspace', icon: <FolderGit2 size={13.5} strokeWidth={1.7} /> },
    { id: 'clis', label: 'CLIs', icon: <Terminal size={13.5} strokeWidth={1.7} />, badge: readyCount },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-6"
      style={{ backgroundColor: 'var(--backdrop)' }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="kumpanya-modal flex max-h-[85vh] w-full max-w-[560px] flex-col overflow-hidden rounded-[12px] border"
        style={{
          backgroundColor: 'var(--in)',
          borderColor: 'var(--l2)',
          boxShadow: 'var(--shadow-modal)',
        }}
      >
        {/* Header */}
        <div
          className="flex h-[50px] shrink-0 items-center justify-between px-5"
        >
          <h2 className="text-[14.5px] font-semibold" style={{ color: 'var(--ink)' }}>
            Settings
          </h2>
          <IconButton onClick={onClose} aria-label="Close settings">
            <X size={15} strokeWidth={1.6} />
          </IconButton>
        </div>

        {/* Tab bar */}
        <div
          role="tablist"
          aria-label="Settings sections"
          className="flex shrink-0 items-center gap-1 border-b px-4"
          style={{ borderColor: 'var(--ln)' }}
        >
          {tabs.map((tab) => {
            const selected = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`settings-tab-${tab.id}`}
                aria-selected={selected}
                aria-controls={`settings-panel-${tab.id}`}
                onClick={() => setActiveTab(tab.id)}
                className="relative inline-flex h-[36px] items-center gap-1.5 rounded-t-[6px] px-2.5 text-[13px] transition-colors hover:bg-[var(--hv)] hover:text-[var(--ink)]"
                style={{
                  color: selected ? 'var(--ink)' : 'var(--mu)',
                  fontWeight: 500,
                }}
              >
                <span style={{ color: selected ? 'var(--ink)' : 'var(--fa)' }}>{tab.icon}</span>
                <span>{tab.label}</span>
                {tab.badge !== undefined && (
                  <span
                    className="tabular-nums rounded-[5px] px-1.5 py-[1px] text-[11px] font-normal"
                    style={{
                      backgroundColor: 'var(--sl)',
                      color: 'var(--mu)',
                    }}
                  >
                    {tab.badge}
                  </span>
                )}
                {selected && (
                  <span
                    aria-hidden="true"
                    className="absolute right-1.5 bottom-[-1px] left-1.5 h-[2px] rounded-full"
                    style={{ backgroundColor: 'var(--ac)' }}
                  />
                )}
              </button>
            );
          })}
        </div>

        {/* Fixed-height tab panel so switching tabs never jumps modal size */}
        <div className="h-[380px] overflow-y-auto px-5 py-4 [scrollbar-gutter:stable]">
          {activeTab === 'general' && (
            <div
              role="tabpanel"
              id="settings-panel-general"
              aria-labelledby="settings-tab-general"
              className="space-y-5"
            >
              {/* Appearance */}
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                    Appearance
                  </div>
                  <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
                    Light or dark theme
                  </div>
                </div>
                <div
                  className="inline-flex h-8 shrink-0 items-center rounded-[7px] p-[2px]"
                  role="group"
                  aria-label="Theme"
                  style={{ backgroundColor: 'var(--sl)' }}
                >
                  {(['light', 'dark'] as const).map((t) => {
                    const active = theme === t;
                    return (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setTheme(t)}
                        className={`inline-flex h-full items-center gap-1.5 rounded-[5px] px-2.5 text-[12.5px] transition-colors ${
                          active ? 'bg-[var(--bb)]' : 'hover:bg-[var(--hv)] hover:text-[var(--ink)]'
                        }`}
                        style={{
                          color: active ? 'var(--ink)' : 'var(--mu)',
                          fontWeight: 500,
                          boxShadow: active ? '0 1px 2px rgba(0, 0, 0, 0.14)' : 'none',
                        }}
                      >
                        {t === 'light' ? (
                          <Sun size={13} strokeWidth={1.7} />
                        ) : (
                          <Moon size={13} strokeWidth={1.7} />
                        )}
                        <span>{t === 'light' ? 'Light' : 'Dark'}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="border-t" style={{ borderColor: 'var(--ln)' }} />

              {/* Default CLI */}
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                    Default CLI
                  </div>
                  <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
                    Pre-selected when creating a new task
                  </div>
                </div>
                <Select
                  ariaLabel="Default CLI"
                  size="md"
                  minMenuWidth={200}
                  value={defaultProvider}
                  onChange={(next) => setDefaultProvider(next)}
                  options={PROVIDER_ORDER.map((id) => ({
                    value: id,
                    label: PROVIDER_LABELS[id],
                    icon: <ProviderIcon provider={id} size={14} decorative />,
                  }))}
                />
              </div>

              <div className="border-t" style={{ borderColor: 'var(--ln)' }} />

              {/* Notifications */}
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                    Desktop notifications
                  </div>
                  <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
                    When an agent finishes and Kumpanya is in the background
                  </div>
                </div>
                <Switch
                  label="Desktop notifications"
                  checked={notifications}
                  onChange={setNotifications}
                />
              </div>

              <div className="border-t" style={{ borderColor: 'var(--ln)' }} />

              {/* Browser */}
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                    Agents can use the browser
                  </div>
                  <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
                    Except in Plan mode. They can act on sites you sign in to there.
                  </div>
                </div>
                <Switch
                  label="Agents can use the browser"
                  checked={agentBrowser}
                  onChange={setAgentBrowser}
                />
              </div>

              <div className="border-t" style={{ borderColor: 'var(--ln)' }} />

              {/* Chat titles */}
              <div className="flex items-center justify-between gap-4">
                <div>
                  <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                    Name chats with AI
                  </div>
                  <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
                    Uses a small model of the same CLI once per new chat
                  </div>
                </div>
                <Switch
                  label="Name chats with AI"
                  checked={autoTitles}
                  onChange={setAutoTitles}
                />
              </div>
            </div>
          )}

          {activeTab === 'layout' && (
            <div
              role="tabpanel"
              id="settings-panel-layout"
              aria-labelledby="settings-tab-layout"
              className="space-y-4"
            >
              <div className="text-[12px]" style={{ color: 'var(--mu)' }}>
                Choose what the window shows. Hidden tools are still in the command palette.
              </div>
              {LAYOUT_PARTS.map(({ id, label, hint }) => (
                <div key={id} className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                      {label}
                    </div>
                    <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
                      {hint}
                    </div>
                  </div>
                  <Switch
                    label={label}
                    checked={!hiddenParts.includes(id)}
                    onChange={(shown) =>
                      setHiddenParts((prev) =>
                        shown ? prev.filter((part) => part !== id) : [...prev, id],
                      )
                    }
                  />
                </div>
              ))}
            </div>
          )}

          {activeTab === 'workspace' && (
            <div
              role="tabpanel"
              id="settings-panel-workspace"
              aria-labelledby="settings-tab-workspace"
              className="space-y-4"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="settings-worktree-root"
                    className="block text-[13px] font-medium"
                    style={{ color: 'var(--ink)' }}
                  >
                    Worktree root directory
                  </label>
                  {worktreeRoot.trim() && (
                    <button
                      type="button"
                      onClick={() => setWorktreeRoot('')}
                      className="rounded-[5px] px-1.5 py-0.5 text-[12px] font-medium transition-colors hover:bg-[var(--hv)] hover:underline"
                      style={{ color: 'var(--ac-fg)' }}
                    >
                      Reset
                    </button>
                  )}
                </div>
                <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
                  Optional custom folder for isolated task worktrees. Leave blank for default.
                </div>
                <input
                  id="settings-worktree-root"
                  type="text"
                  value={worktreeRoot}
                  onChange={(e) => setWorktreeRoot(e.target.value)}
                  placeholder="~/.kumpanya/worktrees"
                  className="no-ligatures mt-2.5 h-9 w-full rounded-[7px] border px-3 font-mono text-[12px] outline-none placeholder:text-[var(--fa)] focus:border-[var(--ac)]"
                  style={{
                    backgroundColor: 'var(--bg)',
                    borderColor: 'var(--l2)',
                    color: 'var(--ink)',
                  }}
                />
              </div>

              <div
                className="rounded-[9px] border p-3.5 text-[12.5px] leading-[1.55]"
                style={{
                  backgroundColor: 'var(--pn)',
                  borderColor: 'var(--ln)',
                  color: 'var(--mu)',
                }}
              >
                <div className="font-medium" style={{ color: 'var(--ink)' }}>
                  Default worktree layout
                </div>
                <p className="mt-1">
                  Tasks create isolated Git worktrees under{' '}
                  <code
                    className="no-ligatures rounded-[4px] px-1 py-0.5 font-mono text-[11.5px]"
                    style={{ backgroundColor: 'var(--sl)', color: 'var(--ink)' }}
                  >
                    ~/.kumpanya/worktrees
                  </code>{' '}
                  using branch prefix{' '}
                  <code
                    className="no-ligatures rounded-[4px] px-1 py-0.5 font-mono text-[11.5px]"
                    style={{ backgroundColor: 'var(--sl)', color: 'var(--ink)' }}
                  >
                    kumpanya/&lt;slug&gt;
                  </code>
                  .
                </p>
              </div>
            </div>
          )}

          {activeTab === 'clis' && (
            <div
              role="tabpanel"
              id="settings-panel-clis"
              aria-labelledby="settings-tab-clis"
            >
              <div className="mb-3.5 flex items-center justify-between gap-3">
                <div>
                  <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                    CLI binary paths
                  </div>
                  <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
                    Override auto-detected executable locations if needed
                  </div>
                </div>
                <RescanButton
                  variant="secondary"
                  scanning={Boolean(rescanning)}
                  onRescan={onRescanClis}
                />
              </div>

              <div className="space-y-2.5">
                {PROVIDER_ORDER.map((id) => {
                  const cli = clis.find((c) => c.id === id);
                  const installed = Boolean(cli?.installed);
                  return (
                    <div
                      key={id}
                      className="rounded-[9px] border p-3"
                      style={{
                        backgroundColor: 'var(--pn)',
                        borderColor: 'var(--ln)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2 text-[12.5px]">
                        <span className="flex min-w-0 items-center gap-2 font-medium" style={{ color: 'var(--ink)' }}>
                          <ProviderIcon provider={id} size={14} decorative />
                          <span className="truncate">{PROVIDER_LABELS[id]}</span>
                        </span>
                        <span
                          className="tabular-nums shrink-0 rounded-[5px] px-1.5 py-[1px] text-[11px]"
                          style={{
                            backgroundColor: installed ? 'var(--ga)' : 'var(--sl)',
                            color: installed ? 'var(--gr)' : 'var(--fa)',
                          }}
                        >
                          {installed
                            ? `${cli?.version ?? 'Detected'} · ${
                                cli?.modelsLoading
                                  ? 'loading…'
                                  : `${cli?.models.length ?? 0} ${cli?.models.length === 1 ? 'model' : 'models'}`
                              }`
                            : 'Not detected'}
                        </span>
                      </div>
                      <input
                        type="text"
                        aria-label={`${PROVIDER_LABELS[id]} binary path`}
                        value={cliOverrides[id] ?? ''}
                        onChange={(e) =>
                          setCliOverrides((prev) => ({ ...prev, [id]: e.target.value }))
                        }
                        placeholder={cli?.resolvedPath ?? `Auto-detect ${id}`}
                        className="no-ligatures mt-2 h-8 w-full rounded-[7px] border px-2.5 font-mono text-[11.5px] outline-none placeholder:text-[var(--fa)] focus:border-[var(--ac)]"
                        style={{
                          backgroundColor: 'var(--in)',
                          borderColor: 'var(--l2)',
                          color: 'var(--ink)',
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex h-[54px] shrink-0 items-center justify-end gap-2 border-t px-5"
          style={{ borderColor: 'var(--ln)' }}
        >
          {saveError && (
            <span
              role="alert"
              title={saveError}
              className="mr-auto min-w-0 truncate text-[12.5px]"
              style={{ color: 'var(--rd)' }}
            >
              {saveError}
            </span>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" disabled={saving || saved} onClick={() => void handleSave()}>
            {saved && <Check size={13.5} strokeWidth={2} />}
            {saving ? 'Saving…' : saved ? 'Saved' : 'Save'}
          </Button>
        </div>
      </div>
    </div>
  );
}

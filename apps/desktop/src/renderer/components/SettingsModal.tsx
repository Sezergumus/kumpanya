import React, { useEffect, useState } from 'react';
import { Check, FolderGit2, LayoutPanelLeft, ListChecks, Palette, SlidersHorizontal, Terminal, X } from 'lucide-react';
import {
  PROVIDER_LABELS,
  MAX_PARALLEL_JOBS,
  MAX_SMALL_PLAN_JOBS,
  type PlanApproval,
  PROVIDER_ORDER,
  type AppSettings,
  type DetectedCli,
  type Project,
  type ProjectChecks,
  type ProviderId,
  type UiPart,
} from '@kumpanya/protocol';
import { applyLook, readOwnPicture, saveOwnPicture, type Look } from '../lib/look';
import { AppearanceSettings } from './AppearanceSettings';
import { Button, IconButton } from './Button';
import { ProviderIcon } from './ProviderIcon';
import { ProjectTests, type TestsDraft } from './ProjectTests';
import { RescanButton } from './RescanButton';
import { Select } from './Select';
import { Switch } from './Switch';

export type SettingsTab = 'general' | 'appearance' | 'layout' | 'workspace' | 'tests' | 'clis';

const LAYOUT_PARTS: ReadonlyArray<{ id: UiPart; label: string; hint: string }> = [
  { id: 'usageBar', label: 'Usage', hint: 'Remaining CLI limits, next to the settings icon' },
  { id: 'bots', label: 'Bots', hint: 'Bot list in the sidebar. Scheduled bots run even when hidden.' },
  { id: 'verify', label: 'AI review button', hint: 'Ask another CLI to check the changes' },
  { id: 'commitReview', label: 'Commit reviewer', hint: 'Commit icon next to each project' },
  { id: 'orchestrator', label: 'Orchestrator', hint: 'Plan one goal with several agents' },
];

const PLAN_APPROVAL_HINTS: Record<PlanApproval, string> = {
  always: 'Every plan waits until you start it',
  big: `Plans that touch risky areas, have more than ${MAX_SMALL_PLAN_JOBS} jobs or rest on a guess wait for you`,
  never: 'Plans start alone. Risky changes nobody planned still wait for you.',
};

interface SettingsModalProps {
  open: boolean;
  initialTab: SettingsTab;
  settings: AppSettings;
  clis: DetectedCli[];
  onClose: () => void;
  onSave: (patch: Partial<AppSettings>) => Promise<void>;
  onRescanClis: () => Promise<string | null>;
  rescanning?: boolean;
  projects: readonly Project[];
  /** The one on screen. */
  projectId: string | null;
  onSuggestChecks: (projectId: string) => Promise<ProjectChecks | null>;
  onSaveProject: (projectId: string, checks: ProjectChecks, grow: boolean) => Promise<void>;
  /** Closes the settings and gets a task for it ready. */
  onWriteTests: (projectId: string) => void;
}

export function SettingsModal({
  open,
  initialTab,
  settings,
  clis,
  onClose,
  onSave,
  onRescanClis,
  rescanning,
  projects,
  projectId,
  onSuggestChecks,
  onSaveProject,
  onWriteTests,
}: SettingsModalProps) {
  const [activeTab, setActiveTab] = useState<SettingsTab>('general');
  const [look, setLook] = useState<Look>({ theme: settings.theme, ...settings.themeOptions });
  const [ownPicture, setOwnPicture] = useState(readOwnPicture);
  const [defaultProvider, setDefaultProvider] = useState<ProviderId>(settings.defaultProvider);
  const [worktreeRoot, setWorktreeRoot] = useState(settings.worktreeRoot ?? '');
  const [cliOverrides, setCliOverrides] = useState<Partial<Record<ProviderId, string>>>({
    ...settings.cliOverrides,
  });
  const [notifications, setNotifications] = useState(settings.notifications);
  const [agentBrowser, setAgentBrowser] = useState(settings.agentBrowser);
  const [botTalk, setBotTalk] = useState(settings.botTalk);
  const [maxParallelJobs, setMaxParallelJobs] = useState(settings.maxParallelJobs);
  const [reviewJobs, setReviewJobs] = useState(settings.reviewJobs);
  const [planApproval, setPlanApproval] = useState(settings.planApproval);
  const [autoTitles, setAutoTitles] = useState(settings.autoTitles);
  const [hiddenParts, setHiddenParts] = useState(settings.hiddenParts);
  const [testDrafts, setTestDrafts] = useState<Record<string, TestsDraft>>({});
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setActiveTab(initialTab);
    setSaved(false);
    setSaveError(null);
  }, [open, initialTab]);

  // The check stays for a moment before the window closes.
  useEffect(() => {
    if (!open || !saved) return;
    const timer = window.setTimeout(onClose, 600);
    return () => window.clearTimeout(timer);
    // onClose is a new function on every render and must not restart the wait.
  }, [open, saved]);

  useEffect(() => {
    if (open) {
      setTestDrafts({});
      setLook({ theme: settings.theme, ...settings.themeOptions });
      setOwnPicture(readOwnPicture());
      setDefaultProvider(settings.defaultProvider);
      setWorktreeRoot(settings.worktreeRoot ?? '');
      setCliOverrides({ ...settings.cliOverrides });
      setNotifications(settings.notifications);
      setAgentBrowser(settings.agentBrowser);
      setBotTalk(settings.botTalk);
      setMaxParallelJobs(settings.maxParallelJobs);
      setPlanApproval(settings.planApproval);
      setReviewJobs(settings.reviewJobs);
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
      const { theme, ...themeOptions } = look;
      if (ownPicture && ownPicture !== readOwnPicture()) saveOwnPicture(ownPicture);
      for (const [id, { test, setup, grow }] of Object.entries(testDrafts)) {
        await onSaveProject(id, { test: test.trim(), setup: setup.trim() }, grow);
      }
      await onSave({
        theme,
        themeOptions,
        defaultProvider,
        worktreeRoot: worktreeRoot.trim(),
        cliOverrides: nextOverrides,
        notifications,
        agentBrowser,
        botTalk,
        maxParallelJobs,
        planApproval,
        reviewJobs,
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
    { id: 'general', label: 'General', icon: <SlidersHorizontal size={14} strokeWidth={1.7} /> },
    { id: 'appearance', label: 'Appearance', icon: <Palette size={14} strokeWidth={1.7} /> },
    { id: 'layout', label: 'Layout', icon: <LayoutPanelLeft size={14} strokeWidth={1.7} /> },
    { id: 'workspace', label: 'Workspace', icon: <FolderGit2 size={14} strokeWidth={1.7} /> },
    { id: 'tests', label: 'Tests', icon: <ListChecks size={14} strokeWidth={1.7} /> },
    { id: 'clis', label: 'CLIs', icon: <Terminal size={14} strokeWidth={1.7} />, badge: readyCount },
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-6"
      style={{
        // Theme choices show on the window behind the dialog, so it stays visible.
        backgroundColor:
          activeTab === 'appearance'
            ? 'color-mix(in srgb, var(--backdrop) 30%, transparent)'
            : 'var(--backdrop)',
      }}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Settings"
        className="kumpanya-modal flex h-[520px] max-h-[88vh] w-full max-w-[740px] overflow-hidden rounded-[12px] border"
        style={{
          backgroundColor: 'var(--in)',
          borderColor: 'var(--l2)',
          boxShadow: 'var(--shadow-modal)',
        }}
      >
        {/* Sections */}
        <div
          className="flex w-[172px] shrink-0 flex-col border-r px-2.5"
          style={{ backgroundColor: 'var(--pn)', borderColor: 'var(--ln)' }}
        >
          <h2
            className="flex h-[50px] shrink-0 items-center px-2.5 text-[15px] font-semibold"
            style={{ color: 'var(--ink)' }}
          >
            Settings
          </h2>
          <div
            role="tablist"
            aria-label="Settings sections"
            aria-orientation="vertical"
            className="flex min-h-0 flex-col gap-0.5 overflow-y-auto"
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
                  className={`flex h-[32px] shrink-0 items-center gap-2.5 rounded-[8px] px-2.5 text-left text-[13px] font-medium transition-colors hover:text-[var(--ink)] ${
                    selected ? 'bg-[var(--sl)]' : 'hover:bg-[var(--hv)]'
                  }`}
                  style={{ color: selected ? 'var(--ink)' : 'var(--mu)' }}
                >
                  {tab.icon}
                  <span className="flex-1">{tab.label}</span>
                  {tab.badge !== undefined && (
                    <span className="tabular-nums text-[12px] font-normal" style={{ color: 'var(--fa)' }}>
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col">
          <div className="flex h-[50px] shrink-0 items-center justify-between pr-3 pl-5">
            <h3 className="text-[13px] font-[550]" style={{ color: 'var(--ink)' }}>
              {tabs.find((tab) => tab.id === activeTab)?.label}
            </h3>
            <IconButton onClick={onClose} aria-label="Close settings">
              <X size={16} strokeWidth={1.7} />
            </IconButton>
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-4 [scrollbar-gutter:stable]">
            {activeTab === 'appearance' && (
              <div role="tabpanel" id="settings-panel-appearance" aria-labelledby="settings-tab-appearance">
                <AppearanceSettings
                  look={look}
                  ownPicture={ownPicture}
                  onChange={(nextLook, nextPicture) => {
                    setLook(nextLook);
                    setOwnPicture(nextPicture);
                    applyLook(nextLook, nextPicture);
                  }}
                />
              </div>
            )}

            {activeTab === 'general' && (
              <div
                role="tabpanel"
                id="settings-panel-general"
                aria-labelledby="settings-tab-general"
                className="space-y-5"
              >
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

                {/* Bots asking bots */}
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                      Bots can ask each other
                    </div>
                    <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
                      Up to 12 messages for each of yours. Each one runs the other bot's CLI and uses
                      its quota.
                    </div>
                  </div>
                  <Switch label="Bots can ask each other" checked={botTalk} onChange={setBotTalk} />
                </div>

                <div className="border-t" style={{ borderColor: 'var(--ln)' }} />

                {/* Plans */}
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                      Jobs at the same time
                    </div>
                    <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
                      For plans with several bots. The other jobs wait for their turn.
                    </div>
                  </div>
                  <Select
                    ariaLabel="Jobs at the same time"
                    size="sm"
                    minMenuWidth={80}
                    value={String(maxParallelJobs)}
                    onChange={(value) => setMaxParallelJobs(Number(value))}
                    options={Array.from({ length: MAX_PARALLEL_JOBS }, (_, i) => ({
                      value: String(i + 1),
                      label: String(i + 1),
                    }))}
                  />
                </div>

                <div className="border-t" style={{ borderColor: 'var(--ln)' }} />

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                      Ask before a plan starts
                    </div>
                    <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
                      {PLAN_APPROVAL_HINTS[planApproval]}
                    </div>
                  </div>
                  <Select
                    ariaLabel="Ask before a plan starts"
                    size="sm"
                    minMenuWidth={140}
                    value={planApproval}
                    onChange={setPlanApproval}
                    options={[
                      { value: 'always', label: 'Always' },
                      { value: 'big', label: 'Only big plans' },
                      { value: 'never', label: 'Never' },
                    ]}
                  />
                </div>

                <div className="border-t" style={{ borderColor: 'var(--ln)' }} />

                <div className="flex items-center justify-between gap-4">
                  <div>
                    <div className="text-[13px] font-medium" style={{ color: 'var(--ink)' }}>
                      Review each job
                    </div>
                    <div className="mt-0.5 text-[12px]" style={{ color: 'var(--mu)' }}>
                      Another CLI reads the work of every job in a plan and uses its quota. Tests run
                      without any quota.
                    </div>
                  </div>
                  <Switch label="Review each job" checked={reviewJobs} onChange={setReviewJobs} />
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
                        className="rounded-[6px] px-1.5 py-0.5 text-[12px] font-medium transition-colors hover:bg-[var(--hv)] hover:underline"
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
                    className="no-ligatures mt-2.5 h-8 w-full rounded-[8px] border px-3 font-mono text-[12px] outline-none placeholder:text-[var(--fa)] focus:border-[var(--ac)]"
                    style={{
                      backgroundColor: 'var(--bg)',
                      borderColor: 'var(--l2)',
                      color: 'var(--ink)',
                    }}
                  />
                </div>

                <div
                  className="rounded-[8px] border p-4 text-[12px] leading-[1.55]"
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
                      className="no-ligatures rounded-[4px] px-1 py-0.5 font-mono text-[12px]"
                      style={{ backgroundColor: 'var(--sl)', color: 'var(--ink)' }}
                    >
                      ~/.kumpanya/worktrees
                    </code>{' '}
                    using branch prefix{' '}
                    <code
                      className="no-ligatures rounded-[4px] px-1 py-0.5 font-mono text-[12px]"
                      style={{ backgroundColor: 'var(--sl)', color: 'var(--ink)' }}
                    >
                      kumpanya/&lt;slug&gt;
                    </code>
                    .
                  </p>
                </div>
              </div>
            )}

            {activeTab === 'tests' && (
              <div role="tabpanel" id="settings-panel-tests" aria-labelledby="settings-tab-tests">
                <ProjectTests
                  projects={projects}
                  initialId={projectId}
                  drafts={testDrafts}
                  onChange={(id, draft) => setTestDrafts((prev) => ({ ...prev, [id]: draft }))}
                  onSuggest={onSuggestChecks}
                  onWriteTests={onWriteTests}
                />
              </div>
            )}

            {activeTab === 'clis' && (
              <div
                role="tabpanel"
                id="settings-panel-clis"
                aria-labelledby="settings-tab-clis"
              >
                <div className="mb-4 flex items-center justify-between gap-3">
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
                        className="rounded-[8px] border p-3"
                        style={{
                          backgroundColor: 'var(--pn)',
                          borderColor: 'var(--ln)',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2 text-[12px]">
                          <span className="flex min-w-0 items-center gap-2 font-medium" style={{ color: 'var(--ink)' }}>
                            <ProviderIcon provider={id} size={14} decorative />
                            <span className="truncate">{PROVIDER_LABELS[id]}</span>
                          </span>
                          <span
                            className="tabular-nums shrink-0 rounded-[6px] px-1.5 py-[1px] text-[11px]"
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
                          className="no-ligatures mt-2 h-8 w-full rounded-[8px] border px-2.5 font-mono text-[12px] outline-none placeholder:text-[var(--fa)] focus:border-[var(--ac)]"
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
                className="mr-auto min-w-0 truncate text-[12px]"
                style={{ color: 'var(--rd)' }}
              >
                {saveError}
              </span>
            )}
            <Button variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button variant="primary" disabled={saving || saved} onClick={() => void handleSave()}>
              {saved && <Check size={14} strokeWidth={2} />}
              {saving ? 'Saving…' : saved ? 'Saved' : 'Save'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}

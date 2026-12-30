import React, { useEffect, useState } from 'react';
import { Dices, Folder, Eye, FilePen, Zap } from 'lucide-react';
import {
  BOT_AVATAR_BODIES,
  BOT_AVATAR_COLORS,
  BOT_AVATAR_EYES,
  BOT_AVATAR_HEADS,
  BOT_AVATAR_MOUTHS,
  PERMISSION_MODE_DESCRIPTIONS,
  PERMISSION_MODE_LABELS,
  PERMISSION_MODE_ORDER,
  type Bot,
  type BotAvatar as BotAvatarData,
  type BotSchedule,
  type DetectedCli,
  type EffortLevel,
  type PermissionMode,
  type Project,
  type ProviderId,
} from '@kumpanya/protocol';
import { BotAvatar, type BotAvatarMood } from './BotAvatar';
import { Button } from './Button';
import { ConfirmDialog } from './ConfirmDialog';
import { EffortSelector, getSupportedEfforts } from './EffortSelector';
import { ModelSelector } from './ModelSelector';
import { ScheduleEditor } from './ScheduleEditor';
import { Select } from './Select';

export interface BotFormValues {
  name: string;
  role: string;
  instructions: string;
  provider: ProviderId;
  model: string | null;
  effort: EffortLevel | null;
  permissionMode: PermissionMode;
  projectId: string | null;
  avatar: BotAvatarData;
  schedule: BotSchedule | null;
}

export interface BotPageProps {
  bot: Bot | null;
  draft: BotFormValues;
  mood: BotAvatarMood;
  projects: Project[];
  clis: DetectedCli[];
  saving: boolean;
  error: string | null;
  onChangeDraft: (next: BotFormValues) => void;
  onSurpriseMe: () => void;
  onDelete?: (botId: string) => Promise<void>;
}

const AVATAR_PART_GROUPS: Array<{
  key: 'body' | 'eyes' | 'head' | 'mouth';
  label: string;
  options: readonly string[];
}> = [
  { key: 'body', label: 'Body', options: BOT_AVATAR_BODIES },
  { key: 'eyes', label: 'Eyes', options: BOT_AVATAR_EYES },
  { key: 'head', label: 'Head', options: BOT_AVATAR_HEADS },
  { key: 'mouth', label: 'Mouth', options: BOT_AVATAR_MOUTHS },
];

export function BotPage({
  bot,
  draft,
  mood,
  projects,
  clis,
  saving,
  error,
  onChangeDraft,
  onSurpriseMe,
  onDelete,
}: BotPageProps) {
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  useEffect(() => {
    setDeleteDialogOpen(false);
  }, [bot?.id]);

  const setPart = (key: 'body' | 'eyes' | 'head' | 'mouth', value: string) => {
    onChangeDraft({
      ...draft,
      avatar: { ...draft.avatar, [key]: value } as BotAvatarData,
    });
  };

  const handleConfirmDelete = async () => {
    if (!bot || !onDelete) return;
    await onDelete(bot.id);
    setDeleteDialogOpen(false);
  };

  const PermIcon =
    draft.permissionMode === 'plan'
      ? Eye
      : draft.permissionMode === 'auto'
        ? FilePen
        : Zap;

  return (
    <div className="flex min-h-0 flex-1 overflow-hidden" style={{ backgroundColor: 'var(--bg)' }}>
      {/* Main editable bot card */}
      <section className="flex min-w-0 flex-1 flex-col overflow-y-auto">
        <div className="mx-auto w-full max-w-[720px] px-6 py-8">
          <div className="flex flex-wrap items-center gap-3.5">
            <BotAvatar avatar={draft.avatar} size={84} mood={mood} />
            <div className="min-w-[180px] flex-1">
              <input
                type="text"
                value={draft.name}
                maxLength={80}
                spellCheck={false}
                aria-label="Bot name"
                onChange={(e) => onChangeDraft({ ...draft, name: e.target.value })}
                placeholder="Bot name"
                className="block w-full max-w-[300px] rounded-[7px] border border-transparent bg-transparent px-2 py-0.5 -ml-2 text-[20px] font-semibold tracking-[-0.015em] outline-none hover:border-[var(--l2)] focus:border-[var(--ac)]"
                style={{ color: 'var(--ink)' }}
              />
              <input
                type="text"
                value={draft.role}
                maxLength={160}
                aria-label="Bot role"
                onChange={(e) => onChangeDraft({ ...draft, role: e.target.value })}
                placeholder="Short role description"
                className="mt-0.5 block w-full max-w-[300px] rounded-[7px] border border-transparent bg-transparent px-2 py-0.5 -ml-2 text-[13.5px] font-normal outline-none hover:border-[var(--l2)] focus:border-[var(--ac)]"
                style={{ color: 'var(--mu)' }}
              />
            </div>
            <Button variant="secondary" onClick={onSurpriseMe}>
              <Dices size={15} strokeWidth={1.7} />
              <span>Surprise me</span>
            </Button>
          </div>

          <div className="mt-7 flex items-baseline justify-between gap-2">
            <h2
              className="text-[14px] font-[550]"
              style={{ color: 'var(--ink)' }}
            >
              Instructions
            </h2>
            <span
              className="no-ligatures truncate font-mono text-[11.5px]"
              style={{ color: 'var(--fa)' }}
            >
              ~/.kumpanya/bots/{bot ? bot.slug : '<slug>'}/BOT.md
            </span>
          </div>

          <div
            className="mt-2 overflow-hidden rounded-[9px] border"
            style={{
              backgroundColor: 'var(--in)',
              borderColor: 'var(--ln)',
            }}
          >
            <textarea
              rows={8}
              value={draft.instructions}
              aria-label="Bot instructions"
              onChange={(e) => onChangeDraft({ ...draft, instructions: e.target.value })}
              placeholder="Describe what this bot should do and how it should respond."
              className="block w-full resize-y bg-transparent px-3.5 py-3 text-[13.5px] leading-[1.6] outline-none placeholder:text-[var(--fa)]"
              style={{ color: 'var(--ink)' }}
            />
          </div>

          <ScheduleEditor
            schedule={draft.schedule}
            onChange={(schedule) => onChangeDraft({ ...draft, schedule })}
          />

          {error && (
            <p className="mt-3 text-[13px]" style={{ color: 'var(--rd)' }}>
              {error}
            </p>
          )}
        </div>
      </section>

      {/* Right inspector: look & runs with */}
      <aside
        className="flex w-[276px] shrink-0 flex-col overflow-y-auto border-l lg:w-[324px]"
        style={{
          backgroundColor: 'var(--bg)',
          borderColor: 'var(--ln)',
        }}
      >
        {AVATAR_PART_GROUPS.map((group) => (
          <div key={group.key} className="shrink-0">
            <div
              className="mt-3.5 mb-0.5 flex h-[26px] items-center px-3.5 text-[13.5px] font-[550]"
              style={{ color: 'var(--ink)' }}
            >
              {group.label}
            </div>
            <div className="flex flex-wrap gap-1 px-3 pb-1">
              {group.options.map((opt) => {
                const selected = draft.avatar[group.key] === opt;
                const previewAvatar: BotAvatarData = {
                  ...draft.avatar,
                  [group.key]: opt,
                } as BotAvatarData;
                return (
                  <button
                    key={opt}
                    type="button"
                    aria-label={`${group.label}: ${opt}`}
                    aria-pressed={selected}
                    onClick={() => setPart(group.key, opt)}
                    className={`grid h-[44px] w-[44px] place-items-center rounded-[9px] transition-colors ${
                      selected ? 'bg-[var(--sl)]' : 'hover:bg-[var(--hv)]'
                    }`}
                    style={{
                      boxShadow: selected ? 'inset 0 0 0 1.5px var(--ac)' : 'none',
                    }}
                  >
                    <BotAvatar avatar={previewAvatar} size={34} mood="open" />
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        <div className="shrink-0">
          <div
            className="mt-3.5 mb-1 flex h-[26px] items-center px-3.5 text-[13.5px] font-[550]"
            style={{ color: 'var(--ink)' }}
          >
            Colour
          </div>
          <div className="flex flex-wrap gap-2 px-3.5 pt-1 pb-2">
            {BOT_AVATAR_COLORS.map((color, idx) => {
              const selected = draft.avatar.color === color;
              return (
                <button
                  key={color}
                  type="button"
                  aria-label={`Colour ${idx + 1}`}
                  aria-pressed={selected}
                  onClick={() =>
                    onChangeDraft({
                      ...draft,
                      avatar: { ...draft.avatar, color },
                    })
                  }
                  className="h-[22px] w-[22px] rounded-full transition-[box-shadow,transform] hover:scale-110"
                  style={{
                    backgroundColor: color,
                    outline: selected ? '2px solid var(--ac)' : 'none',
                    outlineOffset: selected ? '2px' : '0px',
                  }}
                />
              );
            })}
          </div>
        </div>

        <div className="shrink-0 space-y-2.5 px-3.5 pt-4 pb-4">
          <div
            className="text-[13.5px] font-[550]"
            style={{ color: 'var(--ink)' }}
          >
            Runs with
          </div>

          <div className="space-y-1">
            <span className="text-[12px]" style={{ color: 'var(--mu)' }}>
              CLI and model
            </span>
            <ModelSelector
              provider={draft.provider}
              value={draft.model ?? undefined}
              clis={clis}
              onChange={(nextProvider, nextModel) => {
                const supported = getSupportedEfforts(
                  nextProvider,
                  nextModel ?? undefined,
                  clis,
                );
                const nextEffort =
                  draft.effort && supported.levels.includes(draft.effort)
                    ? draft.effort
                    : null;
                onChangeDraft({
                  ...draft,
                  provider: nextProvider,
                  model: nextModel,
                  effort: nextEffort,
                });
              }}
              placement="down"
              compact={false}
              fullWidth
            />
          </div>

          <div className="space-y-1">
            <span className="text-[12px]" style={{ color: 'var(--mu)' }}>
              Effort
            </span>
            <EffortSelector
              provider={draft.provider}
              model={draft.model ?? undefined}
              clis={clis}
              value={draft.effort ?? undefined}
              onChange={(effort) => onChangeDraft({ ...draft, effort })}
              placement="down"
              compact={false}
              fullWidth
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="bot-page-project"
              className="flex items-center gap-1.5 text-[12px]"
              style={{ color: 'var(--mu)' }}
            >
              <Folder size={13} strokeWidth={1.6} />
              <span>Project</span>
            </label>
            <Select
              id="bot-page-project"
              ariaLabel="Project"
              size="md"
              fullWidth
              value={draft.projectId ?? ''}
              onChange={(next) => onChangeDraft({ ...draft, projectId: next || null })}
              options={[
                { value: '', label: 'No project' },
                ...projects.map((p) => ({
                  value: p.id,
                  label: p.name,
                })),
              ]}
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="bot-page-permission"
              className="flex items-center gap-1.5 text-[12px]"
              style={{ color: 'var(--mu)' }}
            >
              <PermIcon size={13} strokeWidth={1.6} />
              <span>Permission</span>
            </label>
            <Select
              id="bot-page-permission"
              ariaLabel="Permission"
              size="md"
              fullWidth
              value={draft.permissionMode}
              onChange={(next) => onChangeDraft({ ...draft, permissionMode: next })}
              title={PERMISSION_MODE_DESCRIPTIONS[draft.permissionMode]}
              options={PERMISSION_MODE_ORDER.map((mode) => {
                const ModeIcon = mode === 'plan' ? Eye : mode === 'auto' ? FilePen : Zap;
                return {
                  value: mode,
                  label: PERMISSION_MODE_LABELS[mode],
                  description: PERMISSION_MODE_DESCRIPTIONS[mode],
                  icon: <ModeIcon size={13.5} strokeWidth={1.6} style={{ color: 'var(--mu)' }} />,
                };
              })}
            />
          </div>
        </div>

        <span className="min-h-[12px] flex-1" />

        {bot && onDelete && (
          <div
            className="flex shrink-0 flex-wrap items-center gap-2 border-t px-3 py-2.5"
            style={{ borderColor: 'var(--ln)' }}
          >
            <Button
              variant="danger"
              disabled={saving}
              onClick={() => setDeleteDialogOpen(true)}
            >
              Delete bot
            </Button>
          </div>
        )}
      </aside>

      {bot && onDelete && (
        <ConfirmDialog
          open={deleteDialogOpen}
          title="Delete bot?"
          description={`Are you sure you want to delete "${bot.name}"? Its conversation history will also be removed.`}
          confirmLabel="Delete bot"
          danger
          busy={saving}
          onCancel={() => {
            if (!saving) setDeleteDialogOpen(false);
          }}
          onConfirm={handleConfirmDelete}
        />
      )}
    </div>
  );
}

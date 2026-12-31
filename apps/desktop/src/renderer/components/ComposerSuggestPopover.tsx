import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Sparkles } from 'lucide-react';
import type { Bot, SkillInfo } from '@kumpanya/protocol';
import type { ComposerTriggerKind } from '../lib/mentions';
import type { AppCommand } from '../lib/commands';
import { BotAvatar } from './BotAvatar';
import { FileIcon } from './FileIcon';
import { ProviderIcon } from './ProviderIcon';
import { nameOf } from '../lib/fileLinks';
import { anchorRect } from '../lib/anchorRect';

export interface ComposerSuggestPopoverProps {
  kind: ComposerTriggerKind;
  bots: readonly Bot[];
  /** Listed after the bots, and counted on from them in `activeIndex`. */
  files: readonly string[];
  /** Our own, listed before the skills and counted first in `activeIndex`. */
  commands?: readonly AppCommand[];
  skills: readonly SkillInfo[];
  activeIndex: number;
  anchorRef: React.RefObject<HTMLElement | null>;
  onHoverIndex: (index: number) => void;
  onSelectBot: (bot: Bot) => void;
  onSelectFile: (file: string) => void;
  onSelectCommand?: (command: AppCommand) => void;
  onSelectSkill: (skill: SkillInfo) => void;
  onClose: () => void;
}

interface PopoverPos {
  left: number;
  bottom: number;
  width: number;
  maxHeight: number;
}

const POPOVER_MARGIN = 10;
const POPOVER_GAP = 6;
const MAX_POPOVER_HEIGHT = 320;

export function ComposerSuggestPopover({
  kind,
  bots,
  files,
  commands = [],
  skills,
  activeIndex,
  anchorRef,
  onHoverIndex,
  onSelectBot,
  onSelectFile,
  onSelectCommand,
  onSelectSkill,
  onClose,
}: ComposerSuggestPopoverProps) {
  const [pos, setPos] = useState<PopoverPos | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const updatePosition = () => {
      const el = anchorRef.current;
      if (!el) return;
      const rect = anchorRect(el);
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const width = Math.min(kind === 'skill' ? 440 : 340, vw - POPOVER_MARGIN * 2);
      const left = Math.max(POPOVER_MARGIN, Math.min(rect.left + 8, vw - width - POPOVER_MARGIN));
      const bottom = Math.max(POPOVER_MARGIN, vh - rect.top + POPOVER_GAP);
      const maxHeight = Math.max(120, Math.min(MAX_POPOVER_HEIGHT, rect.top - POPOVER_MARGIN - POPOVER_GAP));
      setPos({ left, bottom, width, maxHeight });
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [anchorRef, kind]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[data-suggest-idx="${activeIndex}"]`);
    // Only the arrow keys may scroll the list, never the pointer resting on a cut-off row.
    if (activeEl && !activeEl.matches(':hover')) activeEl.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, kind, bots.length, files.length, commands.length, skills.length]);

  /** The list may open under a pointer that rests. That is not a choice. */
  const hover = (e: React.MouseEvent, idx: number) => {
    if ((e.movementX || e.movementY) && idx !== activeIndex) onHoverIndex(idx);
  };

  if (!pos) return null;

  const isEmpty = kind === 'bot' ? bots.length + files.length === 0 : commands.length + skills.length === 0;

  return createPortal(
    <>
      <div className="fixed inset-0 z-[70]" onClick={onClose} />
      <div
        ref={listRef}
        role="listbox"
        data-suggest-popover={kind}
        aria-label={kind === 'bot' ? 'Mention a bot or file' : 'Run an action'}
        className="kumpanya-popover-up fixed z-[80] overflow-y-auto rounded-[12px] border p-1.5"
        style={
          {
            left: `${pos.left}px`,
            bottom: `${pos.bottom}px`,
            width: `${pos.width}px`,
            maxHeight: `${pos.maxHeight}px`,
            backgroundColor: 'var(--in)',
            borderColor: 'var(--l2)',
            boxShadow: 'var(--shadow-popover)',
          } as React.CSSProperties
        }
      >
        {(isEmpty || (kind === 'bot' && bots.length > 0)) && (
          <Heading>{kind === 'skill' ? 'Actions' : isEmpty ? 'Mentions' : 'Bots'}</Heading>
        )}

        {isEmpty ? (
          <div className="px-2.5 py-2.5 text-[12px]" style={{ color: 'var(--mu)' }}>
            {kind === 'bot' ? 'No matching bots or files' : 'No matching actions'}
          </div>
        ) : kind === 'bot' ? (
          <div className="space-y-0.5">
            {bots.map((bot, idx) => {
              const active = idx === activeIndex;
              return (
                <button
                  key={bot.id}
                  type="button"
                  role="option"
                  data-suggest-idx={idx}
                  aria-selected={active}
                  onMouseMove={(e) => hover(e, idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onSelectBot(bot);
                  }}
                  className={`flex w-full cursor-pointer items-center gap-2.5 rounded-[8px] px-2.5 py-1.5 text-left transition-colors ${
                    active ? 'bg-[var(--hv)]' : 'hover:bg-[var(--hv)]'
                  }`}
                >
                  <BotAvatar avatar={bot.avatar} size={24} mood="open" />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-1.5">
                      <span
                        className="truncate text-[13px] font-medium"
                        style={{ color: 'var(--ink)' }}
                      >
                        {bot.name}
                      </span>
                      {bot.role && (
                        <span
                          className="truncate text-[12px]"
                          style={{ color: 'var(--mu)' }}
                        >
                          {bot.role}
                        </span>
                      )}
                    </span>
                  </span>
                  <ProviderIcon provider={bot.provider} size={14} decorative />
                </button>
              );
            })}
            {files.length > 0 && <Heading>Files</Heading>}
            {files.map((file, fileIdx) => {
              const idx = bots.length + fileIdx;
              const active = idx === activeIndex;
              return (
                <button
                  key={file}
                  type="button"
                  role="option"
                  title={file}
                  data-suggest-idx={idx}
                  aria-selected={active}
                  onMouseMove={(e) => hover(e, idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onSelectFile(file);
                  }}
                  className={`flex w-full cursor-pointer items-center gap-2 rounded-[8px] px-2.5 py-1.5 text-left text-[13px] transition-colors ${
                    active ? 'bg-[var(--hv)]' : 'hover:bg-[var(--hv)]'
                  }`}
                >
                  <span className="grid w-[18px] shrink-0 place-items-center" style={{ color: 'var(--mu)' }}>
                    <FileIcon path={file} size={16} />
                  </span>
                  <span className="shrink-0 font-medium" style={{ color: 'var(--ink)' }}>
                    {nameOf(file)}
                  </span>
                  {/* The end of a folder says more than its start. */}
                  <span className="min-w-0 flex-1 truncate text-left text-[12px] [direction:rtl]" style={{ color: 'var(--mu)' }}>
                    <bdi>{file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : ''}</bdi>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <div className="space-y-0.5">
            {commands.length > 0 && <Heading>Kumpanya</Heading>}
            {commands.map((command, idx) => (
              <button
                key={command.name}
                type="button"
                role="option"
                data-suggest-idx={idx}
                aria-selected={idx === activeIndex}
                onMouseMove={(e) => hover(e, idx)}
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelectCommand?.(command);
                }}
                className={`flex w-full cursor-pointer items-baseline gap-2.5 rounded-[8px] px-2.5 py-1.5 text-left transition-colors ${
                  idx === activeIndex ? 'bg-[var(--hv)]' : 'hover:bg-[var(--hv)]'
                }`}
              >
                <span
                  className="no-ligatures w-[92px] shrink-0 font-mono text-[12px] font-medium"
                  style={{ color: 'var(--ink)' }}
                >
                  /{command.name}
                </span>
                <span className="min-w-0 flex-1 truncate text-[12px]" style={{ color: 'var(--mu)' }}>
                  {command.description}
                </span>
              </button>
            ))}
            {skills.length > 0 && <Heading>Skills</Heading>}
            {skills.map((skill, skillIdx) => {
              const idx = commands.length + skillIdx;
              const active = idx === activeIndex;
              return (
                <button
                  key={`${skill.source}:${skill.name}`}
                  type="button"
                  role="option"
                  data-suggest-idx={idx}
                  aria-selected={active}
                  onMouseMove={(e) => hover(e, idx)}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onSelectSkill(skill);
                  }}
                  className={`flex w-full cursor-pointer flex-col gap-0.5 rounded-[8px] px-2.5 py-1.5 text-left transition-colors ${
                    active ? 'bg-[var(--hv)]' : 'hover:bg-[var(--hv)]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className="no-ligatures truncate font-mono text-[12px] font-medium"
                      style={{ color: 'var(--ink)' }}
                    >
                      /{skill.name}
                    </span>
                    <span
                      className="shrink-0 rounded-[4px] px-1.5 py-[1px] text-[11px]"
                      style={{
                        backgroundColor: skill.source === 'project' ? 'var(--accent-soft)' : 'var(--sl)',
                        color: skill.source === 'project' ? 'var(--ac-fg)' : 'var(--fa)',
                      }}
                    >
                      {skill.source === 'project' ? 'Project' : 'Global'}
                    </span>
                  </div>
                  {skill.description && (
                    <div
                      className="truncate text-[12px]"
                      style={{ color: 'var(--mu)' }}
                    >
                      {skill.description}
                    </div>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </>,
    document.body,
  );
}

function Heading({ children }: { children: React.ReactNode }) {
  return (
    <div className="px-2.5 pt-1 pb-1 text-[12px] font-medium" style={{ color: 'var(--fa)' }}>
      {children}
    </div>
  );
}

export function ActiveContextChips({
  bots,
  skills,
}: {
  bots: readonly Bot[];
  skills: readonly SkillInfo[];
}) {
  if (bots.length === 0 && skills.length === 0) return null;

  return (
    <div
      data-active-context-chips=""
      className="flex flex-wrap items-center gap-1.5 border-b px-3 py-1.5"
      style={{ borderColor: 'var(--ln)' }}
    >
      {bots.map((bot, idx) => (
        <span
          key={bot.id}
          className="inline-flex h-[22px] items-center gap-1.5 rounded-full pr-2 pl-1 text-[12px] font-medium"
          style={{
            backgroundColor: 'var(--accent-soft)',
            color: 'var(--ac-fg)',
          }}
        >
          <BotAvatar avatar={bot.avatar} size={16} mood="open" />
          <span>{idx === 0 ? `Routing to ${bot.name}` : `@${bot.name}`}</span>
        </span>
      ))}
      {skills.map((skill) => (
        <span
          key={`${skill.source}:${skill.name}`}
          className="no-ligatures inline-flex h-[22px] items-center gap-1 rounded-[6px] px-1.5 font-mono text-[12px] font-medium"
          style={{
            backgroundColor: 'var(--cd)',
            color: 'var(--cc)',
          }}
        >
          <Sparkles size={12} strokeWidth={1.7} />
          <span>/{skill.name}</span>
        </span>
      ))}
    </div>
  );
}

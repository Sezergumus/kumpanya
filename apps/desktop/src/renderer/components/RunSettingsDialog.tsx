import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { CommandGuess, Project, ProjectRun } from '@kumpanya/protocol';
import { Button } from './Button';

function Field({
  label,
  hint,
  was,
  value,
  placeholder,
  disabled,
  autoFocus,
  onChange,
}: {
  label: string;
  hint: string;
  /** The value of the start that failed, when this one is different. */
  was?: string;
  value: string;
  placeholder: string;
  disabled: boolean;
  autoFocus?: boolean;
  onChange: (value: string) => void;
}) {
  const id = useId();
  return (
    <div className="mt-4">
      <label htmlFor={id} className="text-[13px] font-[550]">
        {label}
      </label>
      <input
        id={id}
        type="text"
        spellCheck={false}
        autoFocus={autoFocus}
        aria-describedby={`${id}-hint`}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value)}
        className="no-ligatures mt-1.5 h-8 w-full rounded-[8px] border px-3 font-mono text-[12px] outline-none placeholder:text-[var(--fa)] focus:border-[var(--ac)]"
        style={{ backgroundColor: 'var(--in)', borderColor: 'var(--l2)', color: 'var(--ink)' }}
      />
      <p id={`${id}-hint`} className="mt-1 text-[12px]" style={{ color: 'var(--mu)' }}>
        {was === undefined || was === value ? (
          hint
        ) : (
          <>
            Before: <code className="no-ligatures font-mono break-all">{was || 'nothing'}</code>
          </>
        )}
      </p>
    </div>
  );
}

/** Asks how a project starts. Shown on the first run, from the menu next to the button and after a failed start. */
export function RunSettingsDialog({
  project,
  onSuggest,
  onAsk,
  isFix = false,
  onTellBot,
  onSave,
  onClose,
}: {
  project: Project;
  onSuggest: () => Promise<ProjectRun>;
  /** Asks a small model. Left out when that is off in the settings. */
  onAsk?: () => Promise<CommandGuess>;
  /** Opened for a start that failed, so the model is asked at once. */
  isFix?: boolean;
  /** Hands the error to the bot of the task. */
  onTellBot?: () => void;
  /** Resolves to the error text, or null when it was saved. */
  onSave: (run: ProjectRun, start: boolean) => Promise<string | null>;
  onClose: () => void;
}) {
  const titleId = useId();
  const [command, setCommand] = useState(project.run?.command ?? '');
  const [setup, setSetup] = useState(project.run?.setup ?? '');
  const [copy, setCopy] = useState(project.run?.copy.join(', ') ?? '');
  const [loading, setLoading] = useState(!project.run);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [asking, setAsking] = useState(false);
  const [guess, setGuess] = useState<CommandGuess | null>(null);
  const [askError, setAskError] = useState<string | null>(null);
  const isOpen = useRef(true);
  /** What the user typed is never replaced by an answer that comes later. */
  const typed = useRef(false);
  const type = (set: (value: string) => void) => (value: string) => {
    typed.current = true;
    set(value);
  };

  const ask = async () => {
    if (!onAsk) return;
    typed.current = false;
    setAsking(true);
    setAskError(null);
    setGuess(null);
    try {
      const answer = await onAsk();
      if (!isOpen.current) return;
      setGuess(answer);
      if (typed.current || answer.isProjectFault || !answer.command) return;
      setCommand(answer.command);
      setSetup(answer.setup);
    } catch (err) {
      if (isOpen.current) setAskError(err instanceof Error ? err.message : 'The model could not be asked.');
    } finally {
      if (isOpen.current) setAsking(false);
    }
  };

  useEffect(() => {
    isOpen.current = true;
    if (isFix) void ask();
    return () => {
      isOpen.current = false;
    };
    // Only for the dialog as it opens.
  }, []);

  const answerText = asking
    ? isFix
      ? 'Reading the error…'
      : 'Asking a small model…'
    : askError
      ? askError
      : guess && !guess.command
        ? `${guess.by} could not tell. ${guess.reason}`
        : guess
          ? `${guess.reason} Found by ${guess.by}.`
          : 'Not sure? A small model can look at the project.';

  useEffect(() => {
    if (!loading) return;
    let active = true;
    onSuggest()
      .then((run) => {
        if (!active) return;
        setCommand(run.command);
        setSetup(run.setup);
        setCopy(run.copy.join(', '));
        if (!run.command) void ask();
      })
      .catch(() => {
        // The guess is only a help. The fields stay empty.
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
    // Only for the dialog as it opens.
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      if (!saving) onClose();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [saving, onClose]);

  const save = async (start: boolean) => {
    if (!command.trim() || saving) return;
    setSaving(true);
    const files = copy.split(',').map((file) => file.trim()).filter(Boolean);
    const failure = await onSave({ command: command.trim(), setup: setup.trim(), copy: files }, start);
    setSaving(false);
    setError(failure);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex items-center justify-center p-4"
      style={{ backgroundColor: 'var(--backdrop)' }}
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <form
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="kumpanya-modal max-h-full w-full max-w-[480px] overflow-y-auto rounded-[12px] border p-5"
        style={{
          backgroundColor: 'var(--bg)',
          borderColor: 'var(--l2)',
          color: 'var(--ink)',
          boxShadow: 'var(--shadow-modal)',
        }}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          void save(true);
        }}
      >
        <h2 id={titleId} className="text-[15px] leading-[1.35] font-semibold">
          {isFix ? `${project.name} did not start` : `How does ${project.name} start?`}
        </h2>
        <Field
          label="Start command"
          hint="Every task gets its own port, in PORT. Write {port} if the command needs it."
          placeholder={loading ? 'Looking at the project…' : 'npm run dev'}
          was={isFix ? project.run?.command : undefined}
          value={command}
          disabled={loading}
          autoFocus
          onChange={type(setCommand)}
        />
        <Field
          label="Setup command"
          hint="Runs once in a new worktree, before the first start."
          placeholder={loading ? '' : 'npm install'}
          value={setup}
          disabled={loading}
          was={isFix ? project.run?.setup : undefined}
          onChange={type(setSetup)}
        />
        <Field
          label="Files to copy"
          hint="Files a new worktree needs but Git ignores, separated by commas."
          placeholder={loading ? '' : '.env'}
          value={copy}
          disabled={loading}
          onChange={setCopy}
        />
        {onAsk && !loading && (
          <div className="mt-4 flex items-center gap-3 border-t pt-4 text-[12px]" style={{ borderColor: 'var(--ln)' }}>
            <p role="status" className="min-w-0 flex-1 [overflow-wrap:anywhere]" style={{ color: 'var(--mu)' }}>
              {answerText}
            </p>
            {guess?.isProjectFault && onTellBot ? (
              <Button size="sm" onClick={onTellBot}>
                Tell the bot
              </Button>
            ) : (
              // The same files get the same answer, only an error can be read again.
              (!guess || isFix) && (
                <Button size="sm" disabled={asking || saving} onClick={() => void ask()}>
                  {guess || askError ? 'Ask again' : 'Ask AI'}
                </Button>
              )
            )}
          </div>
        )}
        {error && (
          <p role="alert" className="mt-3 text-[13px]" style={{ color: 'var(--rd)' }}>
            {error}
          </p>
        )}
        <div className="mt-5 flex items-center justify-end gap-2">
          <Button variant="ghost" disabled={saving} onClick={onClose}>
            Cancel
          </Button>
          <Button disabled={saving || !command.trim()} onClick={() => void save(false)}>
            Save
          </Button>
          <Button type="submit" variant="primary" disabled={saving || !command.trim()}>
            Save and run
          </Button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

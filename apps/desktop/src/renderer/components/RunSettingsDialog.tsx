import React, { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import type { Project, ProjectRun } from '@kumpanya/protocol';
import { Button } from './Button';

function Field({
  label,
  hint,
  value,
  placeholder,
  disabled,
  autoFocus,
  onChange,
}: {
  label: string;
  hint: string;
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
        className="no-ligatures mt-1.5 h-9 w-full rounded-[7px] border px-3 font-mono text-[12.5px] outline-none placeholder:text-[var(--fa)] focus:border-[var(--ac)]"
        style={{ backgroundColor: 'var(--in)', borderColor: 'var(--l2)', color: 'var(--ink)' }}
      />
      <p id={`${id}-hint`} className="mt-1 text-[12.5px]" style={{ color: 'var(--mu)' }}>
        {hint}
      </p>
    </div>
  );
}

/** Asks how a project starts. Shown on the first run and from the menu next to the button. */
export function RunSettingsDialog({
  project,
  onSuggest,
  onSave,
  onClose,
}: {
  project: Project;
  onSuggest: () => Promise<ProjectRun>;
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

  useEffect(() => {
    if (!loading) return;
    let active = true;
    onSuggest()
      .then((run) => {
        if (!active) return;
        setCommand(run.command);
        setSetup(run.setup);
        setCopy(run.copy.join(', '));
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
          How does {project.name} start?
        </h2>
        <Field
          label="Start command"
          hint="Every task gets its own port, in PORT. Write {port} if the command needs it."
          placeholder={loading ? 'Looking at the project…' : 'npm run dev'}
          value={command}
          disabled={loading}
          autoFocus
          onChange={setCommand}
        />
        <Field
          label="Setup command"
          hint="Runs once in a new worktree, before the first start."
          placeholder={loading ? '' : 'npm install'}
          value={setup}
          disabled={loading}
          onChange={setSetup}
        />
        <Field
          label="Files to copy"
          hint="Files a new worktree needs but Git ignores, separated by commas."
          placeholder={loading ? '' : '.env'}
          value={copy}
          disabled={loading}
          onChange={setCopy}
        />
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

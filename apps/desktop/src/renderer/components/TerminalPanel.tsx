import React, { useEffect, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal, type ITheme } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import type { TerminalOutput } from '../env';
import { Button } from './Button';
import { matchInShell } from '../lib/shortcuts';

const FONT_SIZE = 12.5;
/** A new shell is ready once it has been quiet for a moment. */
const QUIET_MS = 350;

/** What the terminal itself answers to a shell, unlike what the user types. */
// eslint-disable-next-line no-control-regex
const REPLY_RE = /^\x1b\[(?:[IO]|[\d;?>]*[cRny])$/;

/** Commands from the chat that still stand untouched in their shell, so another one can replace them. */
const written = new Map<string, string>();

function readTheme(): ITheme {
  const styles = getComputedStyle(document.documentElement);
  const color = (name: string) => styles.getPropertyValue(name).trim();
  return {
    background: color('--bg'),
    foreground: color('--ink'),
    cursor: color('--ink'),
    cursorAccent: color('--bg'),
    selectionBackground: `${color('--ac')}55`,
  };
}

/** A shell in the task's folder. The shell lives in main, so closing the panel keeps it running. */
export function TerminalPanel({
  taskId,
  cwd,
  look,
  onRestart,
  onFix,
  insert,
  onInserted,
}: {
  taskId: string;
  cwd: string;
  /** Names the current colors. A new value makes the terminal read them again. */
  look: string;
  /** Left out for a shell, which starts again by itself. */
  onRestart?: () => void;
  /** Set after a start that failed. */
  onFix?: () => void;
  /** A command to write behind the prompt. The user runs it, unless it ends with a carriage return. */
  insert?: string;
  onInserted?: () => void;
}) {
  const api = window.kumpanyaHost?.terminal;
  const areaRef = useRef<HTMLDivElement>(null);
  const terminalRef = useRef<Terminal | null>(null);
  const [session, setSession] = useState(0);
  const [ended, setEnded] = useState<string | null>(null);
  const isShell = !onRestart;
  const [ready, setReady] = useState(false);
  const latest = useRef(onInserted);
  latest.current = onInserted;

  useEffect(() => {
    if (!api || !ready || !insert) return;
    const old = written.get(taskId) ?? '';
    if (insert.endsWith('\r')) written.delete(taskId);
    else written.set(taskId, insert);
    void api.write(taskId, '\x7f'.repeat(old.length) + insert);
    terminalRef.current?.focus();
    latest.current?.();
  }, [api, ready, insert, taskId]);

  useEffect(() => {
    const area = areaRef.current;
    if (!api || !area) return;
    let active = true;
    let cleanup = () => {};
    setEnded(null);
    setReady(false);

    const fontFamily = getComputedStyle(document.documentElement)
      .getPropertyValue('--font-mono')
      .trim();

    const start = async () => {
      // xterm measures the font once, so it has to be there first.
      await document.fonts.load(`${FONT_SIZE}px ${fontFamily}`).catch(() => undefined);
      if (!active) return;

      const terminal = new Terminal({
        fontFamily,
        fontSize: FONT_SIZE,
        lineHeight: 1.25,
        cursorBlink: true,
        scrollback: 5000,
        // Shell colors are chosen for dark windows. This keeps them readable in light theme.
        minimumContrastRatio: 4.5,
        theme: readTheme(),
      });
      terminalRef.current = terminal;
      const fit = new FitAddon();
      terminal.loadAddon(fit);
      terminal.open(area);
      fit.fit();
      terminal.attachCustomKeyEventHandler((e) => {
        if (e.type !== 'keydown') return true;
        // Without this the shell would swallow the shortcuts of the app.
        if (matchInShell(e, window.kumpanyaHost?.platform ?? 'win32')) return false;
        if (!e.ctrlKey || e.altKey) return true;
        const key = e.key.toLowerCase();
        // Leave these to the browser, which copies and pastes. Ctrl+C without a selection still interrupts.
        if (key === 'v' && window.kumpanyaHost?.platform !== 'darwin') return false;
        if (key === 'c' && terminal.hasSelection()) {
          window.setTimeout(() => terminal.clearSelection(), 0);
          return false;
        }
        return true;
      });

      // Output can arrive before the snapshot does. Hold it, then skip what the snapshot has.
      let held: TerminalOutput[] | null = [];
      let quiet = 0;
      const waitForQuiet = () => {
        window.clearTimeout(quiet);
        quiet = window.setTimeout(() => active && setReady(true), QUIET_MS);
      };
      const offOutput = api.onOutput((output) => {
        if (output.taskId !== taskId) return;
        waitForQuiet();
        if (held) held.push(output);
        else terminal.write(output.data);
      });
      const offExit = api.onExit((id) => {
        if (id !== taskId) return;
        written.delete(taskId);
        setEnded(isShell ? 'The shell has ended.' : 'The project has stopped.');
      });
      // Wait for the size to settle. The shell redraws its prompt on every step otherwise.
      let settle = 0;
      const resize = new ResizeObserver(() => {
        window.clearTimeout(settle);
        settle = window.setTimeout(() => {
          fit.fit();
          void api.resize(taskId, terminal.cols, terminal.rows);
        }, 80);
      });
      cleanup = () => {
        offOutput();
        offExit();
        resize.disconnect();
        window.clearTimeout(settle);
        window.clearTimeout(quiet);
        terminal.dispose();
        terminalRef.current = null;
      };

      const snapshot = await api.open(taskId, cwd, terminal.cols, terminal.rows);
      if (!active) return;
      if (!snapshot.ok) {
        setEnded(snapshot.error ?? 'Could not start a shell.');
        return;
      }
      if (snapshot.ended) setEnded('The project has stopped.');
      if (snapshot.windowsBuild) {
        terminal.options.windowsPty = { backend: 'conpty', buildNumber: snapshot.windowsBuild };
      }
      const send = () => 
        terminal.onData((data) => {
          if (!REPLY_RE.test(data)) written.delete(taskId);
          void api.write(taskId, data);
        });
      // Replayed output may hold questions the shell already got an answer to. Do not answer twice.
      if (snapshot.fresh) send();
      terminal.write(snapshot.buffer, () => {
        if (active && !snapshot.fresh) send();
      });
      for (const output of held) {
        if (output.end > snapshot.end) terminal.write(output.data);
      }
      held = null;
      if (!snapshot.fresh) waitForQuiet();
      resize.observe(area);
      terminal.focus();
    };
    void start();

    return () => {
      active = false;
      cleanup();
    };
  }, [api, taskId, cwd, session, isShell]);

  useEffect(() => {
    // The theme attribute is set by a parent effect, which runs after this one.
    const frame = requestAnimationFrame(() => {
      if (terminalRef.current) terminalRef.current.options.theme = readTheme();
    });
    return () => cancelAnimationFrame(frame);
  }, [look]);

  if (!api) return null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="min-h-0 flex-1 py-2 pl-3">
        <div ref={areaRef} className="h-full w-full overflow-hidden" />
      </div>
      {ended && (
        <div
          className="flex h-14 shrink-0 items-center justify-between gap-3 border-t px-4 text-[12px]"
          style={{ borderColor: 'var(--ln)', color: 'var(--mu)' }}
        >
          <span className="min-w-0 flex-1 truncate">{onFix ? 'The project stopped with an error.' : ended}</span>
          {onFix && (
            <Button size="sm" onClick={onFix}>
              Fix with AI
            </Button>
          )}
          <Button variant="secondary" size="sm" onClick={() => (onRestart ? onRestart() : setSession((n) => n + 1))}>
            Start again
          </Button>
        </div>
      )}
    </div>
  );
}

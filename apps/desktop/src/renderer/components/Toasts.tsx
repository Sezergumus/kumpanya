import React, { useEffect, useState } from 'react';
import { CircleAlert, CircleCheck, Info, X } from 'lucide-react';
import { IconButton } from './Button';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastItem {
  id: number;
  message: string;
  tone: ToastTone;
}

export type Notify = (message: string, tone?: ToastTone) => void;

const TONES = {
  success: { Icon: CircleCheck, color: 'var(--gr)', duration: 4000 },
  info: { Icon: Info, color: 'var(--mu)', duration: 5000 },
  // Errors are longer and need reading.
  error: { Icon: CircleAlert, color: 'var(--rd)', duration: 9000 },
} as const;

/** Must match the transition of .kumpanya-toast. */
const LEAVE_MS = 180;

function Toast({ toast, onRemove }: { toast: ToastItem; onRemove: (id: number) => void }) {
  const [held, setHeld] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const { Icon, color, duration } = TONES[toast.tone];

  useEffect(() => {
    if (held || leaving) return;
    const timer = window.setTimeout(() => setLeaving(true), duration);
    return () => window.clearTimeout(timer);
  }, [held, leaving, duration]);

  useEffect(() => {
    if (!leaving) return;
    const timer = window.setTimeout(() => onRemove(toast.id), LEAVE_MS);
    return () => window.clearTimeout(timer);
  }, [leaving, onRemove, toast.id]);

  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      data-leaving={leaving || undefined}
      onMouseEnter={() => setHeld(true)}
      onMouseLeave={() => setHeld(false)}
      className="kumpanya-toast pointer-events-auto flex max-w-full items-start gap-2.5 rounded-[10px] border py-2 pr-2 pl-3 text-[13px] leading-[1.45]"
      style={{
        backgroundColor: 'var(--in)',
        borderColor: 'var(--l2)',
        color: 'var(--ink)',
        boxShadow: 'var(--shadow-popover)',
      }}
    >
      <Icon size={16} strokeWidth={1.8} className="mt-[4px] shrink-0" style={{ color }} />
      <span className="line-clamp-4 min-w-0 py-[2.5px] [overflow-wrap:anywhere]">{toast.message}</span>
      <IconButton
        size="sm"
        className="ml-1"
        aria-label="Dismiss notification"
        onClick={() => setLeaving(true)}
      >
        <X size={13} strokeWidth={1.8} />
      </IconButton>
    </div>
  );
}

/** Short messages at the top of the conversation, clear of the composer and the usage bar. */
export function Toasts({
  toasts,
  onRemove,
}: {
  toasts: ToastItem[];
  onRemove: (id: number) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="kumpanya-toasts pointer-events-none fixed z-[95] flex flex-col items-center gap-2">
      {toasts.map((toast) => (
        <Toast key={toast.id} toast={toast} onRemove={onRemove} />
      ))}
    </div>
  );
}

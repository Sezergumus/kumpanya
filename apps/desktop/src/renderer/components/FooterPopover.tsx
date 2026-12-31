import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { anchorRect } from '../lib/anchorRect';
import { IconButton } from './Button';

const MARGIN = 8;
const GAP = 6;

interface FooterPopoverProps {
  icon: React.ReactNode;
  /** Name of the popover, and of the button unless `buttonLabel` is set. */
  label: string;
  buttonLabel?: string;
  title?: string;
  width: number;
  onOpen?: () => void;
  /** An event on the window that opens it too. */
  openEvent?: string;
  children: (close: () => void) => React.ReactNode;
}

/** An icon at the bottom of the sidebar that opens a panel above it. */
export function FooterPopover({
  icon,
  label,
  buttonLabel = label,
  title = label,
  width,
  onOpen,
  openEvent,
  children,
}: FooterPopoverProps) {
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ bottom: number; width: number } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = () => setOpen(false);

  useEffect(() => {
    if (!openEvent) return;
    const show = () => setOpen(true);
    window.addEventListener(openEvent, show);
    return () => window.removeEventListener(openEvent, show);
  }, [openEvent]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      if (!buttonRef.current) return;
      const { top } = anchorRect(buttonRef.current);
      setPos({
        bottom: Math.max(MARGIN, window.innerHeight - top + GAP),
        width: Math.min(width, window.innerWidth - MARGIN * 2),
      });
    };
    place();
    window.addEventListener('resize', place);
    return () => window.removeEventListener('resize', place);
  }, [open, width]);

  return (
    <>
      <IconButton
        ref={buttonRef}
        active={open}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={buttonLabel}
        title={title}
        onClick={() => {
          if (!open) onOpen?.();
          setOpen(!open);
        }}
        className="relative"
      >
        {icon}
      </IconButton>

      {open &&
        pos &&
        createPortal(
          <>
            <div className="fixed inset-0 z-[70]" onClick={close} />
            <div
              role="dialog"
              aria-label={label}
              className="kumpanya-popover-up fixed z-[80] rounded-[12px] border px-4 pt-2 pb-3 text-[13px]"
              style={{
                left: `${MARGIN}px`,
                bottom: `${pos.bottom}px`,
                width: `${pos.width}px`,
                backgroundColor: 'var(--in)',
                borderColor: 'var(--l2)',
                color: 'var(--ink)',
                boxShadow: 'var(--shadow-popover)',
              }}
            >
              {children(close)}
            </div>
          </>,
          document.body,
        )}
    </>
  );
}

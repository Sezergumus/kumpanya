import React from 'react';
import { usePresence } from '../lib/usePresence';

/** A section that folds open and closed. Its content is only mounted while it is visible. */
export function Collapse({
  open,
  className = '',
  children,
}: {
  open: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  const { ref, present } = usePresence<HTMLDivElement>(open, 'height');
  if (!present) return null;
  // flow-root keeps the content's margins inside, so the measured height is the whole height.
  return (
    <div ref={ref} inert={!open} className={`flow-root ${className}`}>
      {children}
    </div>
  );
}

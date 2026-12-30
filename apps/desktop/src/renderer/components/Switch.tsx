import React from 'react';

export function Switch({
  checked,
  onChange,
  label,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={() => onChange(!checked)}
      className="relative h-[20px] w-[34px] shrink-0 rounded-full transition-colors"
      style={{ backgroundColor: checked ? 'var(--ac)' : 'var(--l2)' }}
    >
      <span
        aria-hidden="true"
        className="absolute top-[2px] left-[2px] h-[16px] w-[16px] rounded-full bg-white transition-transform"
        style={{ transform: checked ? 'translateX(14px)' : 'none', boxShadow: '0 1px 2px rgba(0, 0, 0, 0.25)' }}
      />
    </button>
  );
}

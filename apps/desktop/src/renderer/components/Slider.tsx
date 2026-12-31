import React from 'react';

type Props = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type' | 'value' | 'onChange'> & {
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
};

/** A slider in our own look. The input below keeps the keys and what screen readers say. */
export function Slider({ value, min, max, onChange, className = '', style, ...props }: Props) {
  const share = max > min ? (value - min) / (max - min) : 0;
  return (
    <input
      {...props}
      type="range"
      min={min}
      max={max}
      value={value}
      onChange={(e) => onChange(Number(e.target.value))}
      className={`kumpanya-slider ${className}`}
      style={{ ...style, '--share': share } as React.CSSProperties}
    />
  );
}

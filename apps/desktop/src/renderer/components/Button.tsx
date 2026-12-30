import React from 'react';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
export type ButtonSize = 'md' | 'sm';

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  active?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'secondary',
    size = 'md',
    fullWidth = false,
    active = false,
    type = 'button',
    className = '',
    ...props
  },
  ref,
) {
  const classes = [
    'kumpanya-btn',
    `kumpanya-btn-${variant}`,
    size === 'sm' ? 'kumpanya-btn-sm' : '',
    fullWidth ? 'w-full' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      ref={ref}
      type={type}
      data-active={active ? 'true' : undefined}
      className={classes}
      {...props}
    />
  );
});

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: 'md' | 'sm';
  active?: boolean;
}

export const IconButton = React.forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { size = 'md', active = false, type = 'button', className = '', ...props },
  ref,
) {
  const classes = [
    'kumpanya-icon-btn',
    size === 'sm' ? 'kumpanya-icon-btn-sm' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      ref={ref}
      type={type}
      data-active={active ? 'true' : undefined}
      className={classes}
      {...props}
    />
  );
});

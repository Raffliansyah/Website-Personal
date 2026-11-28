import type { ComponentProps } from 'react';
import './primitives.css';

type BadgeProps = ComponentProps<'span'> & {
  variant?: 'neutral' | 'accent' | 'success' | 'warning' | 'error';
};

export default function Badge({ variant = 'neutral', className, ...props }: BadgeProps) {
  const classes = ['ui-badge', `ui-badge--${variant}`, className].filter(Boolean).join(' ');
  return <span {...props} className={classes} />;
}

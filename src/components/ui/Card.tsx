import type { ComponentProps } from 'react';
import './primitives.css';

type CardProps = ComponentProps<'div'> & {
  as?: 'div' | 'article';
  variant?: 'default' | 'elevated';
};

export default function Card({ as: Element = 'div', variant = 'default', className, ...props }: CardProps) {
  const classes = ['ui-card', `ui-card--${variant}`, className].filter(Boolean).join(' ');
  return <Element {...props} className={classes} />;
}

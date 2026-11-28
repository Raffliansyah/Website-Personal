import type { ComponentProps } from 'react';
import { actionClassName } from './actionStyles';
import type { ActionStyleProps } from './actionStyles';
import './primitives.css';

type ButtonLinkProps = ComponentProps<'a'> & ActionStyleProps & { href: string };

export default function ButtonLink({
  variant = 'primary',
  size = 'md',
  className,
  target,
  rel,
  ...props
}: ButtonLinkProps) {
  if (target?.toLowerCase() === '_blank') {
    const tokens = (rel ?? '').split(/\s+/).filter((token) => token && token.toLowerCase() !== 'opener');
    if (!tokens.some((token) => token.toLowerCase() === 'noopener')) tokens.push('noopener');
    rel = tokens.join(' ');
  }

  return <a {...props} target={target} rel={rel} className={actionClassName(variant, size, className)} />;
}

import type { ComponentProps } from 'react';
import { actionClassName } from './actionStyles';
import type { ActionStyleProps } from './actionStyles';
import './primitives.css';

type ButtonProps = ComponentProps<'button'> & ActionStyleProps;

export default function Button({
  type = 'button',
  variant = 'primary',
  size = 'md',
  className,
  ...props
}: ButtonProps) {
  return <button {...props} type={type} className={actionClassName(variant, size, className)} />;
}

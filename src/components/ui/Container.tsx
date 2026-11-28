import type { ComponentProps } from 'react';
import './primitives.css';

export default function Container({ className, ...props }: ComponentProps<'div'>) {
  return <div {...props} className={className ? `ui-container ${className}` : 'ui-container'} />;
}

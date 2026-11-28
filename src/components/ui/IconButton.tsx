import type { ComponentProps, ReactNode } from 'react';
import Button from './Button';

type IconButtonProps = Omit<
  ComponentProps<typeof Button>,
  'children' | 'aria-label' | 'aria-labelledby' | 'size' | 'variant'
> & {
  label: string;
  icon: ReactNode;
};

export default function IconButton({ label, icon, className, ...props }: IconButtonProps) {
  return (
    <Button
      {...props}
      aria-label={label}
      variant="ghost"
      className={className ? `ui-icon-button ${className}` : 'ui-icon-button'}
    >
      <span className="ui-icon-button__icon" aria-hidden="true">{icon}</span>
    </Button>
  );
}

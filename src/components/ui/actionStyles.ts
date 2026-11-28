export type ActionVariant = 'primary' | 'secondary' | 'ghost';
export type ActionSize = 'sm' | 'md' | 'lg';

export interface ActionStyleProps {
  variant?: ActionVariant;
  size?: ActionSize;
}

export function actionClassName(variant: ActionVariant, size: ActionSize, className?: string) {
  return ['ui-action', `ui-action--${variant}`, `ui-action--${size}`, className]
    .filter(Boolean)
    .join(' ');
}

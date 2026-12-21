import React from 'react';
import type { Presentation } from './presentation';

const paint = {
  accent: 'var(--primary-base)',
  muted: 'var(--surface-muted-foreground)',
  paper: 'var(--surface-background)',
  tint: 'var(--release-tint, color-mix(in srgb, var(--primary-base) 18%, var(--surface-background)))',
  none: 'none',
};

export function ReleaseIllustration({ presentation, className }: { presentation: Presentation; className?: string }) {
  const id = React.useId();
  return (
    <svg aria-hidden="true" viewBox="0 0 220 112" className={className} strokeLinejoin="round" strokeLinecap="round"
      style={{ maskImage: 'radial-gradient(ellipse, black 42%, transparent 73%)' }}>
      <defs>
        <pattern id={id} width="28" height="16" patternUnits="userSpaceOnUse">
          <path d="M0 8L14 0L28 8L14 16Z" stroke="currentColor" fill="none" opacity=".14" strokeWidth=".5" />
          <circle cy="8" r=".9" fill="currentColor" opacity=".35" />
        </pattern>
      </defs>
      <rect width="220" height="112" fill={`url(#${id})`} />
      {presentation.paths.map((path, index) => (
        <path key={index} d={path.d} stroke={paint[path.stroke ?? 'accent']} fill={paint[path.fill ?? 'none']}
          strokeWidth={path.width ?? 1.4} opacity={path.opacity} transform={path.transform}
          strokeDasharray={path.dashed ? '3 3' : undefined} />
      ))}
    </svg>
  );
}

import React from 'react';

import { ClockPausedContext } from '@/hooks/clockPausedContext';
import { cn } from '@/lib/utils';
import { GLYPH_CUTS, GLYPH_PATHS as P } from './progressGlyphArt';

export type Activity = 'running' | 'workflow' | 'subagent' | 'shell' | 'image' | 'pullRequest' | 'extensionWait' | 'projectAction' | 'question' | 'permission';

const Still: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <svg viewBox="0 0 24 24" fill="currentColor" className="size-full">{children}</svg>
);

// external: #9414 Chromium keeps a transform animation on an SVG element off the compositor while the page is zoomed or the display is scaled,
// so a part that moves with transform is an HTML box over the icon with its own svg. Opacity animations stay in the still svg.
const Mover: React.FC<{ className: string; children: React.ReactNode }> = ({ className, children }) => (
  <span className={cn('absolute inset-0', className)}><Still>{children}</Still></span>
);

const ART = {
  running: () => <><Still><path d={P.circle} /></Still><Mover className="oc-glyph-pulse"><path d={P.pulseDot} /></Mover></>,
  workflow: () => (
    <Still>
      <path d={P.flowChart} opacity="0.68" />
      {P.nodes.map((node, index) => (
        <path key={node} className="oc-glyph-node" style={{ animationDelay: `${(index - 4) * 600}ms` }} d={node} />
      ))}
    </Still>
  ),
  subagent: () => <><Still><path d={GLYPH_CUTS.subagent[1]} /></Still><Mover className="oc-glyph-eyes"><path d={P.eyes} /></Mover></>,
  shell: () => <Still><path d={GLYPH_CUTS.shell[1]} /><path className="oc-glyph-blink" d={P.cursor} /></Still>,
  image: () => <Still><path d={GLYPH_CUTS.image[1]} /><path className="oc-glyph-blink" d={P.sun} /></Still>,
  pullRequest: () => <Still><path d={P.pullRequest} /><path className="oc-glyph-blink" d={P.branchTip} /></Still>,
  extensionWait: () => <><Still><path d={GLYPH_CUTS.extensionWait[1]} /></Still><Mover className="oc-glyph-hand"><path d={P.hand} /></Mover></>,
  projectAction: () => <Mover className="oc-glyph-beat"><path d={P.pulse} /></Mover>,
  question: () => <><Still><path d={P.circle} /></Still><Mover className="oc-glyph-sway"><path d={P.questionMark} /></Mover></>,
  permission: () => <><Still><path d={P.shield} /></Still><Mover className="oc-glyph-fill"><path className="oc-glyph-fade" d={P.shieldFill} /></Mover></>,
} satisfies Record<Activity, () => React.ReactNode>;

export const ProgressGlyph: React.FC<{ state: Activity; className?: string }> = ({ state, className }) => {
  const paused = React.useContext(ClockPausedContext);
  return (
    <span
      className={cn('relative block size-3 shrink-0', className)}
      data-progress-glyph={state}
      data-paused={paused ? '' : undefined}
      aria-hidden="true"
    >
      {ART[state]()}
    </span>
  );
};

import React from 'react';

import { ClockPausedContext } from '@/hooks/clockPausedContext';
import { cn } from '@/lib/utils';
import { GLYPH_CUTS, GLYPH_PATHS as P } from './progressGlyphArt';

export type Activity = 'running' | 'workflow' | 'subagent' | 'shell' | 'image' | 'pullRequest' | 'extensionWait' | 'projectAction' | 'question' | 'permission';

const ART = {
  running: () => <><path d={P.circle} /><path className="oc-glyph-pulse" d={P.pulseDot} /></>,
  workflow: () => (
    <>
      <path d={P.flowChart} opacity="0.68" />
      {P.nodes.map((node, index) => (
        <path key={node} className="oc-glyph-node" style={{ animationDelay: `${(index - 4) * 600}ms` }} d={node} />
      ))}
    </>
  ),
  subagent: () => (
    <>
      <path d={GLYPH_CUTS.subagent[1]} />
      <path className="oc-glyph-eyes" d={P.eyes} />
    </>
  ),
  shell: () => <><path d={GLYPH_CUTS.shell[1]} /><path className="oc-glyph-blink" d={P.cursor} /></>,
  image: () => <><path d={GLYPH_CUTS.image[1]} /><path className="oc-glyph-blink" d={P.sun} /></>,
  pullRequest: () => <><path d={P.pullRequest} /><path className="oc-glyph-blink" d={P.branchTip} /></>,
  extensionWait: () => <><path d={GLYPH_CUTS.extensionWait[1]} /><path className="oc-glyph-hand" d={P.hand} /></>,
  projectAction: () => <g className="oc-glyph-beat"><path d={P.pulse} /></g>,
  question: () => <><path d={P.circle} /><path className="oc-glyph-sway" d={P.questionMark} /></>,
  permission: () => <><path d={P.shield} /><g className="oc-glyph-fill"><path className="oc-glyph-fade" d={P.shieldFill} /></g></>,
} satisfies Record<Activity, () => React.ReactNode>;

export const ProgressGlyph: React.FC<{ state: Activity; className?: string }> = ({ state, className }) => {
  const paused = React.useContext(ClockPausedContext);
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      className={cn('size-3 shrink-0', className)}
      data-progress-glyph={state}
      data-paused={paused ? '' : undefined}
      aria-hidden="true"
    >
      {ART[state]()}
    </svg>
  );
};

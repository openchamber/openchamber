import React from 'react';
import { useOnDemandComponent } from '@/hooks/useOnDemandComponent';
import { cn } from '@/lib/utils';
import { PlainDiffFallback } from '../message/parts/PlainDiffFallback';
import { isToolDiffPreviewOversized } from '../message/parts/toolDiffPreview';
import { useDrawnDiff } from '@/hooks/useDrawnDiff';

type Preview = React.ComponentType<{ source: string }>;

let loadedPreview: Preview | null = null;
const loadPreview = () => import('./MarkdownDiffPreview').then((module) => {
  loadedPreview = module.default;
  return module.default;
});

function RichDiff({ source }: { source: string }) {
  const [failed, setFailed] = React.useState(false);
  const requested = useOnDemandComponent(!loadedPreview, loadPreview, () => setFailed(true));
  const Preview = loadedPreview ?? requested;
  const { box, preview, drawn, height: held } = useDrawnDiff(source, Preview !== null);
  const height = failed ? undefined : held;

  return (
    <div ref={box} className={drawn ? undefined : cn('relative', height === undefined ? 'overflow-clip' : 'overflow-auto')} style={{ height }}>
      {!drawn && <PlainDiffFallback diff={source} />}
      {Preview && (
        <div ref={preview} className={drawn ? undefined : 'invisible absolute inset-x-0 top-0'} aria-hidden={!drawn || undefined}>
          <Preview source={source} />
        </div>
      )}
    </div>
  );
}

export function MarkdownDiff({ source, incomplete }: { source: string; incomplete: boolean }) {
  const rich = !incomplete && !isToolDiffPreviewOversized(source);
  return (
    <div data-streamdown="code-block-body" data-language="diff">
      {rich ? <RichDiff key={source} source={source} /> : <PlainDiffFallback diff={source} />}
    </div>
  );
}

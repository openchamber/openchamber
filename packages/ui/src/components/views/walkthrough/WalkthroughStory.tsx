import { useMemo, useState } from 'react';
import { SimpleMarkdownRenderer } from '@/components/chat/MarkdownRenderer';
import { CHAT_STRIP_BUTTON_CLASS, chatStripClass } from '@/components/chat/column/chatStrip';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import type { DiffCommentOrigin } from '@/lib/diffCommentOrigin';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { diagramSource } from '@/lib/walkthrough/diagram';
import { resolveCitation, storyBlocks, type StoryBlock } from '@/lib/walkthrough/story';
import type { WalkthroughModel, WalkthroughSource } from '@/lib/walkthrough/types';
import type { WalkthroughReviewView } from './fullyOutdatedView';
import { StepQuestion } from './StepQuestion';
import { HunkRuns } from './WalkthroughStream';

const controls = { compactLayout: true, showPanZoomControls: true, copy: true, download: true };

export function ReadingMode({ story, selectStory, mobile = false }: { story: boolean; selectStory: (value: boolean) => void; mobile?: boolean }) {
  const { t } = useI18n();
  return (
    <div className={cn(chatStripClass(mobile), 'justify-start gap-0')}>
      <button type="button" className={CHAT_STRIP_BUTTON_CLASS} aria-pressed={story} onClick={() => selectStory(true)}>{t('walkthrough.story')}</button>
      <span aria-hidden="true" className="text-muted-foreground">/</span>
      <button type="button" className={CHAT_STRIP_BUTTON_CLASS} aria-pressed={!story} onClick={() => selectStory(false)}>{t('walkthrough.code')}</button>
    </div>
  );
}

interface StoryProps {
  view: WalkthroughReviewView;
  directory: string;
  questions?: { model: WalkthroughModel; source: WalkthroughSource };
  onChat?: () => void;
  commentOrigin?: DiffCommentOrigin;
}

function prepareArticle(view: WalkthroughReviewView) {
  const { walkthrough } = view;
  const hunks = view.hunksById;
  return storyBlocks(walkthrough).map(block => {
    if (block.kind === 'diagram') return block;
    const parts = block.parts.map(part => ({
      ...part, cited: part.aliases && resolveCitation(part.aliases, walkthrough.references, hunks),
    }));
    return { ...block, parts, stale: parts.some(part => part.cited === null), hunks: [...new Set(parts.flatMap(part => part.cited ?? []))] };
  });
}

type Passage = Exclude<ReturnType<typeof prepareArticle>[number], Extract<StoryBlock, { kind: 'diagram' }>>;

function PassageView({ block, directory, questions, commentOrigin, onChat, view }: StoryProps & { block: Passage }) {
  const { t } = useI18n();
  const [active, setActive] = useState<number | null>(null);
  const [files, setFiles] = useState(new Map<string, { path: string; expanded: boolean }>());
  const cited = active === null ? null : block.parts[active]?.cited;
  const Tag = block.kind === 'heading' ? 'h3' : 'div';
  return (
    <section className="mt-4">
      <Tag dir="auto" className={cn('px-4 [overflow-wrap:anywhere]',
        block.kind === 'heading' ? 'typography-settings-section-title mt-6 font-semibold' : 'typography-markdown-body')}>
        {block.parts.map(({ text, style, cited }, index) => {
          const Label = style === 'strong' ? 'strong' : style === 'emphasis' ? 'em' : style === 'code' ? 'code' : 'span';
          return cited?.length ? (
            <button key={index} type="button" aria-expanded={active === index}
              className="oc-control-focus inline cursor-pointer text-start text-primary underline decoration-dotted underline-offset-4 hover:decoration-solid aria-expanded:decoration-solid"
              onClick={() => { setFiles(new Map()); setActive(active === index ? null : index); }}>
              <Label>{text}</Label>
            </button>
          ) : <Label key={index}>{text}</Label>;
        })}
        {block.stale && <span className="typography-meta ms-2 text-status-warning">{t('walkthrough.stop.staleShort')}</span>}
        {block.kind === 'paragraph' && questions && !block.stale && !view.isFullyOutdated && (
          <StepQuestion key={`${questions.model.providerID}/${questions.model.modelID}`} onChat={onChat}
            context={{ directory, ...questions, view, paragraph: block.text, hunks: block.hunks }} />
        )}
      </Tag>
      {cited && (
        <div className="mt-3 border-y border-edge">
          <HunkRuns stopId={`citation-${active}`} hunks={cited} renderSideBySide={false} wrapLines
            commentOrigin={commentOrigin} commentDirectory={directory} unreviewedOnly={false}
            fileExpansionOverrides={files} onToggleFileExpanded={(key, path, expanded) =>
              setFiles(previous => new Map(previous).set(key, { path, expanded }))} />
        </div>
      )}
    </section>
  );
}

export function WalkthroughStory(props: StoryProps) {
  const { view } = props;
  const { title, diagram } = view.walkthrough;
  const blocks = useMemo(() => prepareArticle(view), [view]);
  return (
    <ScrollableOverlay outerClassName="min-h-0 flex-1" data-diff-virtual-root data-diff-virtual-content disableHorizontal>
      <article className="pb-8 pt-3">
        <header className="px-4">
          <h2 dir="auto" className="typography-settings-page-title font-semibold [overflow-wrap:anywhere]">{title}</h2>
        </header>
        {blocks.map((block, index) => block.kind === 'diagram' ? (
          diagram?.length ? <figure key="diagram" dir="ltr" aria-label={title} className="walkthrough-diagram px-4">
            <SimpleMarkdownRenderer content={'```mermaid\n' + diagramSource(diagram) + '\n```'} mermaidControls={controls} enableFileReferences={false} hostsDiagramPreview />
          </figure> : null
        ) : <PassageView key={index} {...props} block={block} />)}
      </article>
    </ScrollableOverlay>
  );
}

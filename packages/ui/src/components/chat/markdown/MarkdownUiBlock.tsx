import type { CustomRendererProps } from 'streamdown';
import { replyUiBlockProgram } from '../uiBlocks/taggedBlocks';
import { useReplyUiBlockComponent, useUiBlockComponent } from '../uiBlocks/useUiBlockComponent';
import { useMarkdownPresentation } from './MarkdownPresentationContext';

export function MarkdownUiBlock(props: CustomRendererProps) {
  const { purpose } = useMarkdownPresentation();
  return purpose === 'image' ? <ImageUiBlock {...props} /> : <ReplyMarkdownUiBlock {...props} />;
}

function ImageUiBlock({ code, isIncomplete }: CustomRendererProps) {
  const UiBlock = useUiBlockComponent();
  if (!UiBlock) return <pre dir="ltr"><code>{code}</code></pre>;
  return <UiBlock source={code} complete={!isIncomplete} />;
}

function ReplyMarkdownUiBlock({ code, isIncomplete, meta }: CustomRendererProps) {
  const { settledReply, directory } = useMarkdownPresentation();
  const ReplyUiBlock = useReplyUiBlockComponent();
  const program = replyUiBlockProgram(code, meta);
  if (!ReplyUiBlock) return <pre dir="ltr"><code>{program}</code></pre>;
  return <ReplyUiBlock code={program} originalSource={code} complete={!isIncomplete} reply={settledReply} directory={directory ?? ''} />;
}

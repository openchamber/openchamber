import type { Components, StreamdownProps } from 'streamdown';
import type { MermaidControls } from './MarkdownPresentationContext';
import { ExportSafeImage, ExportSafeSource, ExportSafeVideo, MarkdownBodyParagraph, MarkdownListItem, MarkdownPre, MarkdownStrong, MarkdownSummary } from './MarkdownBodyComponents';
import { MarkdownPicture } from './MarkdownMedia';
import { MarkdownLink, MarkdownInlineCode } from './MarkdownLink';
import { MarkdownCode } from './MarkdownCode';
import { MarkdownTable, MarkdownTableCell } from './MarkdownTable';
import { MarkdownMermaid } from './MarkdownMermaid';
import { MarkdownSvg } from './MarkdownSvg';
import { MarkdownUiBlock } from './MarkdownUiBlock';
import { MarkdownBlockquote } from './MarkdownBlockquote';

export const defaultMermaidControls: MermaidControls = {
  download: true,
  copy: true,
  showPanZoomControls: true,
};

export const markdownComponents: Components = {
  a: MarkdownLink,
  inlineCode: MarkdownInlineCode,
  code: MarkdownCode,
  pre: MarkdownPre,
  table: MarkdownTable,
  td: MarkdownTableCell,
  th: MarkdownTableCell,
  img: ExportSafeImage,
  picture: MarkdownPicture,
  source: ExportSafeSource,
  video: ExportSafeVideo,
  p: MarkdownBodyParagraph,
  strong: MarkdownStrong,
  li: MarkdownListItem,
  blockquote: MarkdownBlockquote,
  summary: MarkdownSummary,
};

export const markdownLanguageRenderers = [
  { language: 'mermaid', component: MarkdownMermaid },
  { language: 'openui-lang', component: MarkdownUiBlock },
  { language: 'svg', component: MarkdownSvg },
];

export const markdownStreamingRepair: StreamdownProps['remend'] = { linkMode: 'text-only', singleTilde: false };

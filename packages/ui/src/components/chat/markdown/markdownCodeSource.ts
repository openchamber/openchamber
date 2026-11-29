import { stripAnsi } from './highlightsEngine';
import { onDemand } from '../uiBlocks/useUiBlockComponent';

export const shownCode = (source: string, language: string): { code: string; language: string } => (
  language.toLowerCase() === 'ansi' ? { code: stripAnsi(source), language: 'text' } : { code: source, language }
);

const activeSvg = /<script|\son[a-z]+\s*=/i;
export const canRenderMarkdownSvg = (source: string): boolean => !activeSvg.test(source);

export const useReplyCommandCode = onDemand(() => import('./ReplyCommand').then((module) => module.ReplyCommandCode));

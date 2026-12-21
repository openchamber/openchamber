import type { Part } from '@/lib/opencode/model';
import { scriptCards } from '@/lib/opencode/script-cards';
import { renderedPage } from '@/lib/opencode/tools';

export type ShownPage = { callID: string; title: string; ui: string | null };

export const pagesIn = (part: Part): ShownPage[] => {
  if (part.type !== 'tool') return [];
  return (part.tool === 'execute' ? scriptCards(part) : [part]).flatMap((call) => {
    const page = renderedPage(call.tool, call.state);
    return page ? [{ callID: call.callID, title: page.title, ui: page.title ? null : page.ui ?? null }] : [];
  });
};

import { briefDirection, briefFill } from './brief-document.js';
import type { LeadBriefStore } from './brief-store.js';

export const leadBriefEntry = async (briefs: LeadBriefStore, id: string) => {
  const file = await briefs.readRaw(id) ?? '';
  const direction = briefDirection(file);
  return [
    `Your brief: ${briefs.pathOf(id)}. Edit this Markdown file with your file tools. Keep the goal, agreed outcomes, rules and user corrections here. Work status lives on lead.board.`,
    `Team rules: ${briefs.teamPathOf(id)}. Aim for 1,000 characters: every edit adds the whole file to each worker's history.`,
    direction !== file ? 'Read the file for older work notes omitted here.' : '',
    briefFill(file).warning,
    direction.trim() ? `Current brief:\n${direction}` : 'No brief yet.',
  ].filter(Boolean).join('\n');
};

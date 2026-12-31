import { briefDirection, briefFill } from './brief-document.js';
import type { leadBriefEntry as Entry } from '../../../contracts/lib/session-lead/brief-entry.js';

export const leadBriefEntry: typeof Entry = async (briefs, id) => {
  const file = await briefs.readRaw(id) ?? '';
  const current = briefDirection(file);
  return [
    `Your brief: ${briefs.pathOf(id)}. Edit this Markdown file with your file tools. Keep the goal, agreed outcomes, rules and user corrections here. Work status lives on lead.board.`,
    `Team rules: ${briefs.teamPathOf(id)}. Aim for 1,000 characters: every edit adds the whole file to each worker's history.`,
    file !== current ? 'Read the file for older work notes omitted here.' : '',
    briefFill(file).warning,
    current.trim() ? `Current brief:\n${current}` : 'No brief yet.',
  ].filter(Boolean).join('\n');
};

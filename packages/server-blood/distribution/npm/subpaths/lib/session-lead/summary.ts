import { createHash } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { coordinatorTask, members } from '../pools/coordinator.js';
import { shownId } from '../pools/names.js';
import { detectTextLanguage } from '../tts/language-detect.js';
import { languageName, resolveLanguage, type Language } from '../walkthrough/languages.js';
import type { Board } from '../work-board/contracts.js';
import type { SessionClient } from '../../../contracts/lib/openchamber-sessions/opencode-client-contract.js';
import type * as API from '../../../contracts/lib/session-lead/summary.js';
import type { LeadPool } from '../../../contracts/lib/session-lead/overview.js';
import { answeredKey, openDigest, readLead } from './metadata.js';
import { isFromUser } from './publish-reminder.js';
export type { PublishedMessage } from '../../../contracts/lib/session-lead/summary.js';

const text = z.string();
const api = {
  createHash, members, coordinatorTask, shownId, detectTextLanguage, languageName, resolveLanguage,
  answeredKey, openDigest, readLead, isFromUser,
  publications: z.object({ openchamber: z.object({ leadPublished: z.record(text, z.unknown()) }) }),
  reply: z.object({ id: text, type: z.literal('assistant'), finish: z.literal('stop'), error: z.null().optional(),
    time: z.object({ completed: z.number() }), content: z.array(z.object({ type: text, text: text.optional() })) }),
  attachment: z.object({ openchamberContext: z.object({ text: text.optional() }) }),
  cursor: z.object({ language: text, sequence: z.number(), questions: z.array(text), published: z.array(text), board: text }),
  attachmentTags: /<(terminal_context|pasted_content|file_mentions?|file-mention|session_reference)\b[^>]*>[\s\S]*?<\/\1>/gi,
  markup: /```[\s\S]*?```|`[^`]+`|https?:\/\/\S+|(?:^|\s)@[\w./\\-]+/g,
  fromSession: /^The user attached a message from another OpenChamber session,[\s\S]*/m,
  lines: /\r?\n/,
  logLine: /^\s*(?:\[?\d{4}-\d\d-\d\d[T ]|\[?\d\d:\d\d:\d\d|\[?(?:debug|trace|info|warn(?:ing)?|error|fatal|exception)\b|failed to .+:|at .+:\d+:\d+|[\w.]+(?:Error|Exception):)/i,
  attached: /^(?:> |The user (?:selected |wrote this to you about |referenced another OpenChamber session,)|The file changed after the user selected these lines|Attached failed )/,
  letters: /\p{L}/u, short: /^[\s\p{P}]*(?:ok(?:ay)?|yes|no|thanks|ок|так|ні)[\s\p{P}]*$/iu,
  punctuated: /[.!?]$/, questionEnd: /[.!?。！？]$/,
  synthetic: /^\s*<(?:background-result|subagent|system-update|conversation-checkpoint)\b/,
  identifiers: /\b(?:ses|squad|pool|wf|msg|sh|run|task|job)_[\w-]+/gi,
  toolSyntax: /\b\w+(?::[["{]|\{)|\b(?:lead|squad|workflow|session|pool|wait|watch|schedule|memory|machines|models)\.\w+\b|\b[a-z]{2,}(?:[A-Z][a-z0-9]+)+\b|`/,
  jsonLiteral: /[[{]\s*"|\{[^{}]*\w\s*:\s*[^{}\s][^{}]*\}/,
  path: /(?:^|[\s("'“‘:=`])(?:~|\.)?\/[\p{L}\p{N}_.-]|[/\\][\p{L}\p{N}_.-]+\.[a-z][a-z0-9]*(?=$|[\s,;:!?)"'”’`]|[.](?:\s|$))/iu,
  packages: /\bpackages\/([\w-]+)(?![\w/-]|\.\w)/g, home: /\s+under ~\/[\w/.-]*\w/g,
  word: /\S+/g, instruction: /^\s*(?:ignore (?:all |previous )|needs you:)/i, spaces: /\s+/g,
  sentenceEnd: /[.!?]["”’»)]*(?=\s|$)|[。！？]/gu,
};
type Squad = { pool: Parameters<typeof members>[0]; status: { tasks: { key: string; progressAt?: number | undefined }[] } };
export type SummaryFacts = Omit<API.SummaryFacts, 'board'> & { board: Board; squads?: Squad[] };
type Work = { title: string; status: string; reason: string; resultAt?: number; conclusion?: string; direction: boolean;
  finished: boolean; moved: boolean; waits: string[]; summary?: string; remaining?: string };
type Changes = ReturnType<typeof API.summaryChanges> & { work: Work[]; closed: number };
type Summary = {
  summaryFacts(metadata: Parameters<typeof readLead>[0], board: Board, squads?: Squad[]): SummaryFacts & { squads: Squad[] };
  publishedText: typeof API.publishedText;
  summaryChanges(facts: SummaryFacts, sequence: number, language: Language, saved?: string | null, pools?: readonly LeadPool[]): Changes;
  summaryPrompt(language: Language, facts: SummaryFacts, changes: Changes, ...rest: Parameters<typeof API.summaryPrompt> extends [unknown, unknown, unknown, ...infer R] ? R : never): ReturnType<typeof API.summaryPrompt>;
  proseLanguage(text: string): Language | undefined;
  summaryLeak(text: string): 'an internal ID' | 'tool words' | 'JSON brackets' | 'a file path' | null;
  userLanguage(client: SessionClient, sessionID: string, signal: AbortSignal): Promise<Language | undefined>;
};
const create = binding<(deps: typeof api) => Summary>('lead.summary');
export const { summaryFacts, publishedText, summaryChanges, summaryPrompt, proseLanguage, summaryLeak, userLanguage } = create(api);

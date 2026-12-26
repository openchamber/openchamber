import { renderActivity } from './activity.js';
import { excerpt } from './context.js';
import type { AssistTargets, AssistTurn } from './contracts.js';

const MAX_PROMPT_CHARS = 32_000;

const REPLY_RULES = [
  'quote and replies become one-click answers under the latest assistant response. First decide whether that response leaves something for the user to answer: a question, a choice between options, a request for approval, or an offer to do more, such as "I can commit and push this if you want". Judge the meaning, not the punctuation: an offer needs no question mark.',
  'These do not count: a question the response answers itself, a question it only quotes or reports, a question inside a draft, code or other text prepared for someone else, a greeting such as "how can I help?", a courtesy closing such as "let me know if you have questions", a note that work is finished, and the agent saying what it will do next by itself or what it is waiting for from tests, builds or other agents. In those cases return "" and [].',
  'quote: copy the one sentence that asks or offers, character for character from the latest response, with its Markdown and punctuation. Never translate, shorten, join or correct it. If the options are a list, quote the sentence that introduces the choice. If several things are asked, quote the one the replies answer, preferring the decision that blocks the work. Return "" when nothing is asked or offered.',
  'replies: up to three messages the user can send unchanged, written in the user\'s voice to the agent. Each names its decision so it makes sense on its own, in one short sentence, ideally under 70 characters. A bare "Yes" or "Option A" is not enough.',
  'For a choice, give one reply per option the response offers, the recommended one first. For a yes or no decision, give the approval and, when it is a real alternative, the refusal or the other path the response names. For a simple offer, one accepting reply is enough. Replies must differ in what the agent would do next, never only in wording. Do not invent a compromise, a different order of work or a request for more detail to fill the list: one good reply is better than two with a made-up one, and a third belongs only to a third option the response itself names.',
  'When the response asks for several separate decisions, a reply that settles one leaves the rest open. If it recommends an answer to each, the first reply accepts all of its recommendations together, naming them briefly.',
  'Use only options and facts present in the conversation. Never add a commit, push, merge, release, deletion, payment or message to other people that the response did not itself offer.',
  'Return [] for replies, and still return quote, when only the user knows the answer: a name, a value, a file, what they saw on their screen, or an open "what do you think?".',
  'When nothing is asked or offered but work the user requested is unfinished, quote is "" and replies holds one message that continues exactly that work. Finished work, an explanation that was asked for, a plan nobody asked to execute and a caveat about something untested are not unfinished work: return [].',
];

export function buildAssistSystemPrompt({ recap, suggestion }: AssistTargets) {
  return [
    `Return exactly one JSON object with these fields: ${[suggestion ? '"quote" (string), "replies" (array of strings)' : '', recap ? '"recap" (string)' : ''].filter(Boolean).join(', ')}.`,
    recap ? 'recap: WRITE ONE SHORT SENTENCE of at most 20 words. State the single most important result or finding. Skip the backstory, steps, and secondary details.' : '',
    recap ? 'Write the recap for the person using the app, not for someone reviewing its code. Name the feature and the concrete difference the user will notice. Replace generic "implemented and tested" summaries with what now works differently or what was learned. File paths, internal module names, test counts, and lists of checks belong in the recap only when they are the subject of the user\'s request. Preserve a specific finding or limitation when it changes the meaning of the result.' : '',
    recap ? 'For a closing exchange such as a commit, push, acknowledgment, or thank-you, summarize the substantive work from the preceding answers. Commit bookkeeping, authorship, branch names, and hashes are secondary and usually omitted. A recap saying only that optimizations or changes were committed does not serve this purpose.' : '',
    recap ? 'Use the latest state of that work. Distinguish recommendations from actions already performed, and implementations from verified deployments. Retain the reported conclusion without recalculating detailed lists. Earlier unrelated topics are not part of the recap.' : '',
    ...(suggestion ? REPLY_RULES : []),
    'Each turn ends with the session record of what actually ran, outputs omitted. When a response says it could not summarize or confirm the work, take what was done from that record and leave the missing summary or confirmation out. Never call recorded work missing, undone or unconfirmed, and never present a failed, stopped or unfinished step as successful. Without a record, claim no work beyond what the response reports.',
    suggestion ? 'No reply asks to repeat recorded work that succeeded.' : '',
    'Language: every requested field except quote follows the latest user-authored communication, including the user\'s comments on quotes. Ignore the language of the quoted material, code, logs, assistant responses, and these instructions. For a language-neutral acknowledgment use recent user-authored communication. Keep technical names unchanged where useful.',
    recap && suggestion ? 'Keep recap and replies independent: recap may carry earlier substantive work forward, while replies answer only the latest response.' : '',
  ].filter(Boolean).join('\n');
}

function renderTurn(turn: AssistTurn, index: number, userText = turn.user.text, answerText = turn.assistant?.text ?? '', activity = renderActivity(turn.activity)) {
  return [
    `Turn ${index + 1}${turn.complete ? '' : ' (interrupted before a final response)'}`,
    'User message with attached context:', userText,
    turn.complete ? 'Assistant final response:' : 'Assistant progress before interruption:', answerText,
    'What actually ran in this turn, from the session record:', activity,
  ].join('\n');
}

export function buildAssistPrompt(turns: AssistTurn[], targets: AssistTargets, charBudget: number) {
  const budget = Math.min(MAX_PROMPT_CHARS, Math.floor(charBudget));
  if (!Number.isFinite(budget) || budget < 1_000 || !turns.length) return null;
  const languageBudget = Math.min(3_600, Math.floor(budget / 5));
  const language = excerpt(turns.map((turn) => excerpt(turn.user.authored, 1_200)).filter(Boolean).join('\n'), languageBudget);
  const header = 'Recent conversation turns, oldest first. Older turns may be omitted.\n\n';
  const requested = [targets.recap ? 'a reminder of the recent substantive work in recap' : '', targets.suggestion ? 'what the latest response asks or offers in quote, with the ready answers in replies' : ''].filter(Boolean).join(', and ');
  const footer = `\n\n--- End of conversation evidence ---\n\nRecent user-authored communication, excluding attached quotes, oldest first:\n\n${language}\n\nReturn ${requested}.`;
  const available = budget - header.length - footer.length;
  const kept = turns.slice();
  let body = kept.map((turn, i) => renderTurn(turn, i)).join('\n\n---\n\n');
  while (body.length > available && kept.length > 1) {
    kept.shift();
    body = kept.map((turn, i) => renderTurn(turn, i)).join('\n\n---\n\n');
  }
  if (body.length > available) {
    const turn = kept[0];
    if (!turn) return null;
    const activity = renderActivity(turn.activity, Math.floor(available / 4));
    const textBudget = available - renderTurn(turn, 0, '', '', activity).length;
    if (textBudget < 128) return null;
    const answer = turn.assistant?.text ?? '';
    const userBudget = Math.min(turn.user.text.length, Math.max(Math.floor(textBudget / 3), textBudget - answer.length));
    body = renderTurn(turn, 0, excerpt(turn.user.text, userBudget), excerpt(answer, textBudget - userBudget), activity);
  }
  return { text: header + body + footer, language };
}

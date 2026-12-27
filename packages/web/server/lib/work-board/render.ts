import { minutesBetween, oneLine, type Board, type BoardItem, type ItemState, type List } from './contracts.js';

export const BOARD_LIMIT = 6000;
const SUMMARY_LIMIT = 1500;
const SECTION_ROOM = 600;
const MORE_ROOM = 40;
const WHY_SHOWN = 170;
const NAMED = 4;
const NAMED_LIMIT = 260;
const FINISHED_SHOWN = 5;
const LIST_LIMIT = 24_000;

const inState = ({ items }: Board, state: ItemState) => items.filter((item) => item.state === state);
const newestFirst = (items: BoardItem[]) => items.sort((a, b) => (b.since ?? 0) - (a.since ?? 0));
const oldestFirst = (items: BoardItem[]) => items.sort((a, b) => (a.since ?? 0) - (b.since ?? 0));

export const listOf = (items: readonly BoardItem[], list: List) => {
  const submitted = newestFirst(items.filter(({ state }) => state === 'submitted'));
  if (list === 'finished') return submitted.filter(({ owed }) => !owed);
  return (['work', 'verdict'] as const).flatMap((kind) => submitted.filter(({ owed }) => owed === kind));
};

const groups = (board: Board) => ({
  decisions: oldestFirst(inState(board, 'needs decision')),
  judge: listOf(board.items, 'unfinished'),
  finished: listOf(board.items, 'finished'),
  stopped: oldestFirst([...inState(board, 'stopped'), ...['working', 'returned'].flatMap((state) => board.items.filter((item) => item.state === state && item.stuck))]),
  unsubmitted: oldestFirst(inState(board, 'unsubmitted')),
  moving: oldestFirst([...inState(board, 'proving'), ...inState(board, 'landing'), ...inState(board, 'returned').filter(({ stuck }) => !stuck)]),
  working: oldestFirst(inState(board, 'working').filter(({ stuck }) => !stuck)),
});

const number = (value: number) => {
  if (value >= 1e9) return `${(value / 1e9).toFixed(1)}B`;
  if (value >= 1e6) return `${(value / 1e6).toFixed(1)}M`;
  return value >= 1e3 ? `${Math.round(value / 1e3)}k` : String(value);
};
export const age = (from: number, to: number) => {
  const minutes = minutesBetween(from, to);
  if (minutes < 120) return `${minutes} min`;
  return minutes < 48 * 60 ? `${Math.floor(minutes / 60)} h` : `${Math.floor(minutes / 1440)} days`;
};
const spent = ({ tokens, cost }: Pick<BoardItem, 'tokens' | 'cost'>) => [
  ...(tokens ? [`${number(tokens)} tokens`] : []), ...(cost ? [`$${cost.toFixed(2)}`] : []),
];

const facts = (item: BoardItem, now: number) => [
  ...(item.since === null ? [] : [age(item.since, now)]),
  ...(item.worker || item.machine ? [[item.worker, item.machine && `on ${item.machine}`].filter(Boolean).join(' ')] : []),
  ...(item.attempts > 1 ? [`attempt ${item.attempts}`] : []),
  ...spent(item),
];

const row = (item: BoardItem, now: number, short = false) => {
  const title = item.id.endsWith(`/${item.title}`) ? '' : ` "${item.title}"`;
  const why = item.why && !short ? `: ${oneLine(item.why, WHY_SHOWN)}` : '';
  return `- ${item.id}${title} (${facts(item, now).join(', ')})${why}`;
};

const section = (title: string, items: BoardItem[], now: number, room: number, { most = items.length, rest = '', short = false } = {}) => {
  const lines = [`${title}: ${items.length}`];
  let left = room - title.length - 8 - rest.length;
  for (const [index, item] of items.entries()) {
    const line = row(item, now, short);
    const last = index === items.length - 1;
    if (index >= most || line.length + 1 > left - (last ? 0 : MORE_ROOM)) {
      lines.push(`and ${items.length - index} more${rest}`);
      break;
    }
    lines.push(line);
    left -= line.length + 1;
  }
  return lines.join('\n');
};

const counted = (board: Board) => {
  const { decisions, judge, finished, stopped, working, moving, unsubmitted } = groups(board);
  const landing = [...(moving.length ? [`${moving.length} on the way to the branch`] : []), ...(unsubmitted.length ? [`${unsubmitted.length} not submitted`] : [])];
  return `${[`${judge.length} to judge`, ...(finished.length ? [`${finished.length} finished`] : []), `${stopped.length} stopped or stuck`, `${decisions.length} need a decision`, `${working.length} working`, ...landing].join(', ')}.`;
};

const gaps = ({ complete, unread }: Board) => [
  ...(complete ? [] : ['The server is still reading sessions, so some states may be missing. Read the board again in a minute.']),
  ...unread.map((what) => `Could not read ${what}. They are missing here, not finished.`),
];

const closing = (board: Board) => {
  const { tokens, cost, missing, own } = board.spend;
  const count = (state: ItemState) => inState(board, state).length;
  const total = [...(tokens === null ? [] : [`${number(tokens)} tokens`]), ...(cost === null ? [] : [`$${cost.toFixed(2)}`])];
  const waiting = oldestFirst(inState(board, 'ready'));
  const first = waiting[0];
  return [
    `Counts: ${count('planned')} planned, ${count('ready')} ready, ${count('landed') + board.closedTasks} landed, ${count('dropped')} dropped.`,
    ...(first?.since ? [`Ready the longest: ${first.id}, ${age(first.since, board.at)}: ${oneLine(first.why ?? '', 160)}.`] : []),
    `Spent: ${total.length ? total.join(', ') : 'unknown'}${missing ? ` (${missing} sessions report no usage)` : ''}${own === null ? '' : `, and ${number(own)} tokens by you`}.`,
    ...board.copies, ...gaps(board),
  ].join('\n');
};

export const boardText = (board: Board, notes: readonly string[] = []) => {
  const { decisions, judge, finished, stopped, working, moving, unsubmitted } = groups(board);
  const sections: [string, BoardItem[], { most?: number; rest?: string }?][] = [
    ['Need a decision', decisions],
    ['To judge, something is still open (mark what you judged with judged:["id"]; a squad id marks its tasks that need no other call)', judge, { rest: ', all of them: item:"unfinished"' }],
    ['Stopped or stuck', stopped], ['Ended with changes nobody submitted', unsubmitted], ['On the way to the branch, nothing to do', moving], ['Working', working],
    ['Finished, nothing reported open (mark them all with judged:["finished"])', finished, { most: FINISHED_SHOWN, rest: ', all of them: item:"finished"' }],
  ];
  const filled = sections.filter(([, items]) => items.length > 0);
  const top = [...notes.map((note) => oneLine(note, 600)), ...(filled.length ? [] : [board.items.length ? 'Nothing needs you and nothing runs.' : 'The board is empty: this session runs no ownWork sessions, squads or workflows.'])];
  const end = closing(board);
  let room = BOARD_LIMIT - [...top, end].join('\n\n').length - 2;
  const shown = filled.map(([title, items, options], index) => {
    const text = section(title, items, board.at, room - (filled.length - index - 1) * SECTION_ROOM - 2, options);
    room -= text.length + 2;
    return text;
  });
  return [...top, ...shown, end].join('\n\n');
};

export const listText = (board: Board, list: List) => {
  const items = listOf(board.items, list);
  if (!items.length) return [`Nothing on the ${list} list.`, ...gaps(board)].join('\n');
  const title = list === 'finished' ? 'Finished, nothing reported open (mark them all with judged:["finished"])' : 'To judge, something is still open: unfinished work first, then negative verdicts';
  const text = section(title, items, board.at, Infinity);
  const rest = '. Mark or settle some and read the list again';
  const notes = gaps(board);
  const room = LIST_LIMIT - notes.join('\n\n').length - 2;
  return [text.length > room ? section(title, items, board.at, room, { short: true, rest }) : text, ...notes].join('\n\n');
};

export const summaryText = (board: Board) => {
  const { decisions, stopped, judge, finished, unsubmitted } = groups(board);
  const named = (label: string, items: BoardItem[]) => {
    if (!items.length) return [];
    const texts = items.slice(0, NAMED).map(({ id, why }) => `${id}${why ? ` (${oneLine(why, 80)})` : ''}`);
    while (texts.length > 1 && texts.join('; ').length > NAMED_LIMIT) texts.pop();
    const more = items.length > texts.length ? `; and ${items.length - texts.length} more` : '';
    return [`${label}: ${texts.join('; ')}${more}.`];
  };
  return [
    counted(board), ...gaps(board), ...named('Need a decision', decisions), ...named('Stopped or stuck', stopped),
    ...named('Ended unfinished', judge.filter(({ owed }) => owed === 'work')),
    ...named('Ended with changes nobody submitted', unsubmitted), ...board.copies,
    ...(judge.length || finished.length || decisions.length || stopped.length || unsubmitted.length ? ['Details: lead.board.'] : []),
  ].join('\n').slice(0, SUMMARY_LIMIT);
};

export interface ItemDetails {
  attempts: string[];
  reports: string[];
  next: string | null;
}

export const itemText = (item: BoardItem, { attempts, reports, next }: ItemDetails, now: number) => [
  `${item.id} "${item.title}"`,
  `State: ${item.state}${item.stuck ? ', stuck' : ''}${item.since === null ? '' : ` for ${age(item.since, now)}`}${item.why ? `. ${item.why}` : ''}`,
  `Outcome: ${item.outcome}`,
  `Worker: ${[item.worker ?? 'none yet', item.machine && `on ${item.machine}`].filter(Boolean).join(' ')}. Attempts: ${item.attempts}. Spent: ${spent(item).join(', ') || 'unknown'}.`,
  ...attempts,
  ...(reports.length ? reports : ['No report yet.']),
  ...(item.sessionId ? [`Transcript, only if the report is not enough: session.messages with sessionId ${item.sessionId}`] : []),
  ...(next ? [next] : []),
].join('\n\n');

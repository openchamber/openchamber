import type { Message, Part } from '@/lib/opencode/model';

export type QuestionTextRecord = { info: Message; parts: Part[] };

export type QuestionTextItem =
  | { kind: 'text'; key: string; from: 'user' | 'agent'; messageID: string; text: string }
  | { kind: 'mark'; key: 'mark' }
  | { kind: 'turn'; key: string };

export function questionTextItems(
  stored: readonly QuestionTextRecord[],
  card: { messageID: string; id: string },
  { earlier, later }: { earlier: boolean; later: boolean },
  revertedFrom?: string,
) {
  let records = stored;
  if (revertedFrom) {
    const at = stored.findIndex(({ info }) => info.id === revertedFrom);
    records = at < 0 ? stored.filter(({ info }) => info.id < revertedFrom) : stored.slice(0, at);
    if (!records.some(({ info }) => info.id === card.messageID)) return null;
  }
  let turn = 0;
  const turns = records.map(({ info }) => (info.role === 'idle' ? turn++ : turn));
  const cardTurn = turns[records.findIndex(({ info }) => info.id === card.messageID)] ?? 0;

  const items: QuestionTextItem[] = [];
  let shownTurn: number | null = null;
  let hiddenEarlier = false;
  let hasText = false;
  records.forEach(({ info, parts }, index) => {
    const at = turns[index] ?? 0;
    if (info.role !== 'user' && info.role !== 'assistant') return;
    if (at < cardTurn && !earlier) {
      hiddenEarlier = true;
      return;
    }
    if (at > cardTurn && !later) return;
    const push = (item: QuestionTextItem) => {
      if (shownTurn !== null && shownTurn !== at) items.push({ kind: 'turn', key: `turn:${info.id}` });
      shownTurn = at;
      items.push(item);
    };
    let marked = info.id !== card.messageID;
    for (const part of parts) {
      if (part.type === 'text' && part.text.trim()) {
        hasText ||= at === cardTurn;
        push({ kind: 'text', key: part.id, from: info.role === 'user' ? 'user' : 'agent', messageID: info.id, text: part.text });
      } else if (!marked && part.type === 'tool' && part.callID === card.id) {
        marked = true;
        push({ kind: 'mark', key: 'mark' });
      }
    }
    if (!marked) push({ kind: 'mark', key: 'mark' });
  });
  return { items, hasText, hiddenEarlier };
}

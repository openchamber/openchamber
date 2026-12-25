import { getCurrentIntlLocale } from '@/lib/i18n';

export const splitNoteTitle = (body: string) => {
  const lines = body.split('\n');
  const titleIndex = lines.findIndex((line) => line.trim().length > 0);
  if (titleIndex === -1) {
    return { title: '', rest: '' };
  }
  const title = lines[titleIndex]
    .trim()
    .replace(/^#{1,6}\s+/, '')
    .replace(/^[-*+]\s+/, '')
    .replace(/^\*\*(.+)\*\*$/, '$1')
    .trim();
  const rest = lines.slice(titleIndex + 1).join('\n').trim();
  return { title, rest };
};

const isSameDay = (left: Date, right: Date): boolean => (
  left.getFullYear() === right.getFullYear()
  && left.getMonth() === right.getMonth()
  && left.getDate() === right.getDate()
);

export const formatKnowledgeDate = (timestamp: number): string => {
  const now = new Date();
  const date = new Date(timestamp);
  const locale = getCurrentIntlLocale();
  if (isSameDay(date, now)) {
    return date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  }
  return date.toLocaleDateString(locale, date.getFullYear() === now.getFullYear()
    ? { month: 'short', day: 'numeric' }
    : { year: 'numeric', month: 'short', day: 'numeric' });
};

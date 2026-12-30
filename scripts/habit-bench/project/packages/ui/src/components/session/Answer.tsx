import { formatDuration } from '../../lib/formatDuration';
import type { Locale } from '../../lib/i18n';
import { CopyButton } from './CopyButton';

export const Answer = ({ text, milliseconds, locale }: { text: string; milliseconds: number; locale: Locale }) => (
  <article>
    <p>{text}</p>
    <footer>{formatDuration(milliseconds)} <CopyButton text={text} locale={locale} /></footer>
  </article>
);

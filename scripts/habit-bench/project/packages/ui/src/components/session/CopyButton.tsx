import { useState } from 'react';
import { copyText, type CopyState } from '../../lib/copyText';
import { translate, type Locale } from '../../lib/i18n';

export const CopyButton = ({ text, locale }: { text: string; locale: Locale }) => {
  const [state, setState] = useState<CopyState>('idle');
  const label = state === 'copied' ? 'chat.copy.done' : state === 'failed' ? 'chat.copy.failed' : 'chat.copy.label';
  return <button type="button" onClick={() => void copyText(text, setState)}>{translate(locale, label)}</button>;
};

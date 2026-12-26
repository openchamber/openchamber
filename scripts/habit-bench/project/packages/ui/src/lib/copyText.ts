export type CopyState = 'idle' | 'copied' | 'failed';

/** Copies text and reports each state the button should show. */
export const copyText = async (text: string, onState: (state: CopyState) => void): Promise<void> => {
  onState('idle');
  try {
    await navigator.clipboard.writeText(text);
    onState('copied');
  } catch {
    onState('failed');
  }
  setTimeout(() => onState('idle'), 1500);
};

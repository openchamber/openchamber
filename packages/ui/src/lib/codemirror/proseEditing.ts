import type { Extension } from '@codemirror/state';
import { EditorView } from '@codemirror/view';

const phoneKeyboard = EditorView.contentAttributes.of({ autocorrect: 'on', autocapitalize: 'sentences' });

export const proseEditing = (isMobile: boolean): Extension => [
  EditorView.lineWrapping,
  isMobile ? phoneKeyboard : [],
];

import { matchSnippetTrigger } from '@/components/chat/composer/language/triggers';
import type { InlinePicker } from '@/components/inline-picker/useInlinePicker';
import { CommentSnippetAutocomplete } from './CommentSnippetAutocomplete';

export const snippetInlinePicker: InlinePicker = {
  id: 'snippet',
  match: (value, caret) => {
    const query = matchSnippetTrigger(value, caret);
    return query === null ? null : { from: caret - query.length - 1, query };
  },
  width: 420,
  render: (props) => <CommentSnippetAutocomplete {...props} />,
};

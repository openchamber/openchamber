import { SnippetAutocomplete } from '@/components/chat/SnippetAutocomplete';
import type { InlinePickerRenderProps } from '@/components/inline-picker/useInlinePicker';
import { useCommentSnippetDirectory } from './commentSnippets';

export const CommentSnippetAutocomplete = ({ ref, query, style, close, write }: InlinePickerRenderProps) => (
  <SnippetAutocomplete
    ref={ref}
    searchQuery={query}
    directory={useCommentSnippetDirectory()}
    onSnippetSelect={(_snippet, trigger) => write(`#${trigger} `)}
    onClose={close}
    style={style}
  />
);

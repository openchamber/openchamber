import { matchSnippetTrigger } from "@/components/chat/composer/language/triggers";
import { useSnippetsStore } from "@/stores/useSnippetsStore";
import { select } from "../state/bind";
import { SnippetAutocomplete } from "./snippet-autocomplete";
import type { InlinePicker, InlinePickerRenderProps } from "./use-inline-picker";

const loadSnippets = () => void useSnippetsStore.getState().loadSnippets();

function SnippetList(props: { picker: InlinePickerRenderProps }) {
  const snippets = select(useSnippetsStore, (state) => state.snippets);
  return (
    <SnippetAutocomplete
      ref={props.picker.ref}
      searchQuery={props.picker.query}
      snippets={snippets()}
      loadSnippets={loadSnippets}
      openQuickCreate={useSnippetsStore.getState().openQuickCreate}
      style={props.picker.style}
      onSnippetSelect={(_snippet, trigger: string) => props.picker.write(`#${trigger} `)}
      onClose={props.picker.close}
    />
  );
}

export const snippetInlinePicker: InlinePicker = {
  id: "snippet",
  match: (value: string, caret: number) => {
    const query = matchSnippetTrigger(value, caret);
    return query === null ? null : { from: caret - query.length - 1, query };
  },
  width: 420,
  render: (picker: InlinePickerRenderProps) => <SnippetList picker={picker} />,
};

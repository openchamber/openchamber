import { View } from "nsh";

import { FormMarkdown, FormMarkdownFallback } from "../../src/ui/form-markdown";
import { formMarkdownStates } from "../../src/ui/form-markdown.states";

export function FormMarkdownFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {formMarkdownStates.map(({ id, width, direction, pending, props }) => (
        <View testID={id} style={{ width, direction }}>
          {pending ? <FormMarkdownFallback {...props} /> : <FormMarkdown {...props} />}
        </View>
      ))}
    </View>
  );
}

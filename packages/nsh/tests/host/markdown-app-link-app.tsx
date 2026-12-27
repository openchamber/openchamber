import { mount, View } from "nsh";

import "../../src/host/install";

import { AppQuestions } from "../../src/app/shell/app-questions";
import { SimpleMarkdownRenderer } from "../../src/ui/markdown-renderer-impl";

function MarkdownAppLink() {
  return (
    <View class="p-4">
      <SimpleMarkdownRenderer content="[Editor](zed://file/a.rs)" />
      <SimpleMarkdownRenderer content="[Site](https://example.test/a)" />
      <SimpleMarkdownRenderer content="[Shell](ms-msdt:/id)" />
      <AppQuestions />
    </View>
  );
}

mount(MarkdownAppLink);

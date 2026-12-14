import { mount, View } from "nsh";

import { MarkdownContent } from "../../src/ui/markdown-renderer-impl";

const CONTENT = "1. Користувач переходить\n2. المستخدم ينتقل\n\n> Нотатка\n\nEnd\n\n> ملاحظة";

function MarkdownDirectionApp() {
  return (
    <View style={{ direction: "rtl", width: 560 }}>
      <MarkdownContent testID="markdown" content={CONTENT} />
    </View>
  );
}

mount(MarkdownDirectionApp);

import { host, mount, View } from "nsh";

import { MarkdownContent } from "../../src/ui/markdown-renderer-impl";

const CONTENT = "Base\n\n- Bullet\n  - Nested\n\n1. Number\n   - Under number\n\n- [ ] Task\n- [x] Done\n  - Under task\n\n1. [ ] Numbered task\n\n- משימה\n\n- [ ] לעשות";
const NESTED = "1. First\n   1. Inner\n      1. Deep\n      2. Deeper\n   2. Inner two\n2. Second\n   - Dot\n     1. Under dot\n\n- Bullet\n  1. Under bullet";

function MarkdownListsApp() {
  if (host.params.case === "nested") return <MarkdownContent content={NESTED} />;
  return (
    <View style={{ width: 560 }}>
      <MarkdownContent testID="reply" content={CONTENT} />
      <MarkdownContent testID="tool" variant="tool" content={CONTENT} />
    </View>
  );
}

mount(MarkdownListsApp);

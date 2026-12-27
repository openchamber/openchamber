import { host, mount, View } from "nsh";

import { MarkdownContent } from "../../src/ui/markdown-renderer-impl";
import { Toaster } from "../../src/ui/sonner";
import { historyCell } from "../../src/ui/ui-block-context";

const TOOL = "| Name | Note |\n| --- | --- |\n| Pears, green | [guide](https://docs.example.test/a) |\n| a\\|b | **say** \"hi\" |";
const CARD = "| Name | Trend |\n| --- | --- |\n| Builds | \u200B[1,2,3] |";

mount(() => (
  <View style={{ width: 560 }}>
    {host.params.content === "card"
      ? <MarkdownContent content={CARD} cardTables tableCell={historyCell} />
      : <MarkdownContent variant="tool" content={TOOL} />}
    <Toaster />
  </View>
));

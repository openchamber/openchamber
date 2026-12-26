import "../../src/host/install";

import { mount, Text, View } from "nsh";
import { TextView } from "nsh/base";

import { RUNNABLE_FENCES } from "../../src/chat/part-text";

const REPLY = ["bash", "ts", "SH", ""].map((language, index) => `\`\`\`${language}\ncode ${index}\n\`\`\``).join("\n\n");

mount(() => (
  <View class="flex-1 bg-background">
    <TextView
      markdown={REPLY}
      codeBlockHeader
      codeBlockSlotLanguages={RUNNABLE_FENCES}
      renderCodeBlockBeforeActions={(block) => <Text>{`run ${block.code}`}</Text>}
      renderCodeBlockBelow={(block) => <Text>{`below ${block.code}`}</Text>}
    />
  </View>
));

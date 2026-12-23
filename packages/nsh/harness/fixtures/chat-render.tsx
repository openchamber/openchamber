import { host, Text, View } from "nsh";
import { PartText, ToolDiff, Transcript } from "openchamber-native";

import { t } from "../../src/lib/i18n";
import { CHAT_RENDER_WIDTH } from "../../src/ui/chat-render.states";
import { ToolScrollableSection } from "../../src/ui/tool-scrollable-section";

export function ChatRenderFixture() {
  const { fixtures, case: fixtureCase } = host.params;
  const opened = Transcript.openFixture(typeof fixtures === "string" ? fixtures : undefined);
  const id = typeof fixtureCase === "string" ? fixtureCase : "md-vm";
  const partId = `part-${id}`;
  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground antialiased">
      <View testID="chat-render" style={{ width: CHAT_RENDER_WIDTH }}>
        {opened ? (id.startsWith("diff-") ? <ToolScrollableSection><ToolDiff partId={partId} /></ToolScrollableSection> : (
          <PartText
            partId={partId}
            variant="assistant"
            codeCopyLabel={t("markdownRenderer.code.actions.copyTitle")}
            codeCopiedLabel={t("markdownRenderer.code.actions.copiedTitle")}
          />
        )) : <Text>no fixture</Text>}
      </View>
    </View>
  );
}

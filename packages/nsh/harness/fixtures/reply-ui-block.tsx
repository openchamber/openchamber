import { host, platform, View } from "nsh";

import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { sessionStorage } from "../../src/state/storage";
import { ReplyUiBlock } from "../../src/ui/reply-ui-block";
import { replyUiBlockColumns, seedReplyDrafts } from "../../src/ui/reply-ui-block.states";
import { probe } from "../probe";

export function ReplyUiBlockFixture() {
  const runtimeKey = getRuntimeKey();
  seedReplyDrafts(sessionStorage, runtimeKey);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (host.params.draftScopeProof === "true") {
    const apiBaseUrl = getRuntimeApiBaseUrl();
    host.on("reply-ui-block:switch-runtime", () => {
      switchRuntimeEndpoint({
        apiBaseUrl,
        runtimeKey: getRuntimeKey() === runtimeKey ? "reply-ui-block:alternate-runtime" : runtimeKey,
      });
    });
  }
  const attempts = new Set<string>();
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-4 bg-background p-4 text-foreground antialiased">
      {replyUiBlockColumns.map(({ states }) => (
        <View class="items-start gap-2">
          {states.map(({ id, width, direction, props, delivery }) => (
            <View testID={id} style={{ width, direction }}>
              <ReplyUiBlock
                {...props}
                sendUiBlockReplyAnswer={delivery ? async (target, answer, text) => {
                  probe(id)();
                  probe(JSON.stringify({ target, answer, text }))();
                  if (delivery === "pending") await new Promise<void>(() => {});
                  if (delivery === "failure" && !attempts.has(id)) {
                    attempts.add(id);
                    throw new Error("Fixture delivery failed");
                  }
                } : undefined}
              />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

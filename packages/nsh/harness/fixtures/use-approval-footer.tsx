import { host, platform, Text, View } from "nsh";

import { useApprovalFooter } from "../../src/ui/use-approval-footer";
import { approvalFooterStates } from "../../src/ui/use-approval-footer.states";
import { probe } from "../probe";

export function ApprovalFooterFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {approvalFooterStates.map(({ id, width, direction, sessionKey, directory, baseDisplayMessages, trailingStreamingEntry, footer }) => (
        <View testID={`${id}-frame`} class="p-2 bg-background" style={{ width, direction }}>
          {useApprovalFooter(sessionKey, directory, baseDisplayMessages, trailingStreamingEntry, footer === undefined ? undefined : (
            <View testID={id} class="bg-muted">
              <Text class="text-start text-[14px] leading-[20px]">{footer}</Text>
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

import { View } from "nsh";

import { AccountWindowNotice } from "../../src/ui/account-window-notice";
import { accountWindowNoticeStates } from "../../src/ui/account-window-notice.states";

export function AccountWindowNoticeFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {accountWindowNoticeStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <AccountWindowNotice testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}

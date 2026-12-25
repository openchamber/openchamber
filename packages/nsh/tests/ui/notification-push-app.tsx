import { mount, signal, View } from "nsh";

import { heldAnswer } from "../../src/host/held-answer";
import { NotificationSettings } from "../../src/ui/notification-settings";
import type { BrowserPush } from "../../src/ui/notification-settings";

const shown = signal(true);
const answers = [Promise.resolve(true)];
const never = new Promise<boolean>(() => {});
const browserPush: BrowserPush = {
  supported: true,
  held: heldAnswer<boolean>(),
  isSubscribed: () => answers.pop() ?? never,
  enable: async () => ({ status: "enabled" }),
  disable: async () => ({ status: "disabled" }),
};

mount(() => (
  <View class="flex-col">
    <View testID="toggle" role="button" class="h-8 w-20" onPress={() => shown.update((value) => !value)} />
    {shown() ? <NotificationSettings testID="page" runtime="browser" notificationPermission="granted" browserPush={browserPush} /> : null}
  </View>
));

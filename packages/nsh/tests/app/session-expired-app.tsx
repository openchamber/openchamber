import "../../src/host/install";

import { host, mount, signal, View } from "nsh";
import { Input } from "nsh/base";

import { bridgeI18n } from "../../src/state/i18n-bridge";
import { OpenCodeCompatibilityGate } from "../../src/ui/open-code-compatibility-gate";
import { SessionAuthGate } from "../../src/ui/session-auth-gate";

const session = signal<"ok" | "expired">("ok");
host.on("session", (state) => session.set(state === "expired" ? "expired" : "ok"));
const auth = {
  checkStatus: async () => ({ kind: "authenticated" as const }),
  submitPassword: async () => ({ kind: "authenticated" as const }),
  homeReady: () => true,
  sessionState: () => session(),
};
const compatibility = {
  takeCompatibilityCheck: () => null,
  runCompatibilityCheck: () => new Promise<never>(() => undefined),
  recoverOpenCode: () => new Promise<never>(() => undefined),
  reload: () => undefined,
};

bridgeI18n();
mount(() => (
  <View class="flex-1">
    <SessionAuthGate auth={auth} testID="gate">
      <OpenCodeCompatibilityGate host={compatibility} testID="compatibility">
        <Input testID="field" class="h-8 w-40" />
      </OpenCodeCompatibilityGate>
    </SessionAuthGate>
  </View>
));

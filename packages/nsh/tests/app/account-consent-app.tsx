import "../../src/host/install";

import { host, mount, Storage, View } from "nsh";

import { AccountConsentHost } from "../../src/app/shell/account-consent-host";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { ANSWERS_KEY, CONSENT_PATH } from "./account-consent-keys";

const answers: string[] = [];
let waiting = [
  { id: "first", hub: "studio", email: "person@example.com", expiresAt: Date.now() + 600_000 },
  { id: "second", hub: "laptop", email: null, expiresAt: Date.now() + 600_000 },
];
type Reply = { requests?: typeof waiting; ok?: boolean; error?: string };
const json = (body: Reply, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

globalThis.fetch = async (input, init) => {
  const path = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid").pathname;
  if (path === CONSENT_PATH) return json({ requests: waiting });
  if (!path.startsWith(`${CONSENT_PATH}/`)) return json({}, 404);
  answers.push(`${path.slice(CONSENT_PATH.length + 1)} ${String(init?.body)}`);
  void Storage.setItem(ANSWERS_KEY, JSON.stringify(answers));
  if (host.params.fail === "true") return json({ error: "gone" }, 500);
  waiting = waiting.filter((entry) => !path.endsWith(entry.id));
  return json({ ok: true });
};

bridgeI18n();
mount(() => (
  <View class="h-[800px] w-[1280px] bg-background">
    <AccountConsentHost testID="consent" />
  </View>
));

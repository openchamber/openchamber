import { mount, openUrl as openWithEngine, Storage, Text } from "nsh";

import "../../src/host/install";

import { useAppLinkTrustStore } from "@/stores/appLinkTrustStore";

import { RESERVED_URL_SCHEMES } from "../../../sdk/src/external-addresses";
import { openGuestAddress } from "../../src/app/guests/open-address";
import { openConfirmedAppLink } from "../../src/host/open-app-link";
import { openUrl } from "../../src/host/open-url";
import {
  getAppLinkConfirmationSnapshot, openAppLinkWithConfirmation, openPressedLink, settleAppLinkConfirmation,
} from "../../src/state/app-link-confirmation";

const OUTSIDE = ["http", "https", "mailto"];
const opened = (run: () => Promise<{ opened: boolean }>) => run().then((answer) => answer.opened, () => false);
const forms = (scheme: string) => [`${scheme}:x`, `${scheme}://x/y`, `${scheme.toUpperCase()}://x`, `  ${scheme}://x`, `\u0001\t\n${scheme}://x`, `${scheme[0]}\t${scheme.slice(1)}://x`];

async function exercise() {
  const reserved = RESERVED_URL_SCHEMES.filter((scheme) => !OUTSIDE.includes(scheme));
  const gate: string[] = [], confirmed: string[] = [], engine: string[] = [], asked: string[] = [], guests: string[] = [];
  for (const scheme of reserved) {
    const guest: Parameters<typeof openGuestAddress>[4] = { capabilities: { requested: ["urlSchemes"], granted: ["urlSchemes"] }, urlSchemes: [scheme] };
    for (const url of forms(scheme)) {
      if (await opened(() => openUrl(url))) gate.push(url);
      if (await opened(() => openConfirmedAppLink(url))) confirmed.push(url);
      if (await opened(() => openWithEngine(url))) engine.push(url);
      if (await openGuestAddress(url, null, true, () => false, guest).catch(() => false)) guests.push(url);
      void openAppLinkWithConfirmation(url);
      if (getAppLinkConfirmationSnapshot()) asked.push(url);
    }
  }
  await Storage.setItem("reserved", JSON.stringify({ count: reserved.length, gate, confirmed, engine, asked, guest: guests }));

  const outside = [
    await opened(() => openUrl(" HTTPS://example.test/a")), await opened(() => openUrl("http://example.test/b")),
    await opened(() => openUrl("mailto:a@example.test?subject=Hi")), await opened(() => openUrl("mailto:a@example.test?x-evil=1")),
  ];
  const unasked = await opened(() => openUrl("zed://file/unasked"));
  const engineTakesApps = await opened(() => openWithEngine("zed://file/engine"));

  openPressedLink("\u0001 ZED://file/cancelled");
  const asks = getAppLinkConfirmationSnapshot()?.url;
  settleAppLinkConfirmation("cancel");
  const once = openAppLinkWithConfirmation("zed://file/once");
  settleAppLinkConfirmation("open");
  await once;
  const trustedAfterOnce = useAppLinkTrustStore.getState().trustedSchemes;
  const trust = openAppLinkWithConfirmation("Zed://file/trusted");
  settleAppLinkConfirmation("trust");
  await trust;
  const trustedAfterTrust = useAppLinkTrustStore.getState().trustedSchemes;
  await openAppLinkWithConfirmation("ZED://file/again");
  void openAppLinkWithConfirmation("obsidian://open");
  const otherSchemeStillAsks = getAppLinkConfirmationSnapshot()?.url;
  settleAppLinkConfirmation("cancel");
  await Storage.setItem("steps", JSON.stringify({ outside, unasked, engineTakesApps, asks, trustedAfterOnce, trustedAfterTrust, otherSchemeStillAsks }));
}

function OpenUrlApp() {
  void exercise().catch((error: Error) => Storage.setItem("failed", `${error.message} ${error.stack}`)).then(() => Storage.setItem("done", "yes"));
  return <Text>open</Text>;
}

mount(OpenUrlApp);

import { host, platform, signal, View } from "nsh";

import { Button } from "../../src/ui/button";
import { MobileDisconnectedHome } from "../../src/ui/mobile-offline-pages";
import { mobileOfflinePagesFixtureState, mobileOfflinePagesStates, offlineDocument, offlineItems } from "../../src/ui/mobile-offline-pages.states";
import { probe } from "../probe";

export function MobileDisconnectedHomeFixture() {
  const { id, start, width, height, direction, notice } =
    mobileOfflinePagesStates.find(({ id }) => id === host.params.case) ?? mobileOfflinePagesFixtureState();
  const loaded = signal(start !== "pending");
  let openPages: (() => void) | undefined;
  const onConnected = probe(`${id}:connected`);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width, height, direction }}>
      <Button testID={`${id}-link`} size="xs" variant="ghost" label="Pages link" onPress={() => openPages?.()} />
      {start === "pending" ? <Button testID={`${id}-load`} size="xs" variant="ghost" label="Load saved pages" onPress={() => loaded.set(true)} /> : null}
      <MobileDisconnectedHome
        testID={id}
        notice={notice ? { kind: notice, label: "Documentation Mac" } : null}
        onConnected={onConnected}
        registerOfflinePagesLink={(open) => {
          openPages = open;
          if (start !== "closed") open();
          return () => { openPages = undefined; };
        }}
        pages={loaded() ? start === "empty" ? [] : offlineItems : null}
        initialOpenPage={start === "detail" ? { receivedId: offlineDocument.receivedId, title: offlineDocument.title ?? "" } : null}
        pageProps={(receivedId) => {
          const page = receivedId === offlineDocument.receivedId ? offlineDocument : { ...offlineDocument, ...offlineItems[1], source: null, answer: null };
          return {
            receivedPage: { page, error: null, missing: false, turnedOff: false, reload: async () => {}, accept: () => {}, fail: () => {} },
            fetchReceivedPageDocument: async () => "<p>The documentation is ready for review.</p>",
          };
        }}
      />
    </View>
  );
}

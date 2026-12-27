import "../../src/host/install";
import { installScreenProviders } from "./screen-providers";

import { mount, signal, Text, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { createWorkStatusImageGallery } from "../../src/app/chat/work-status-images";
import { bridgePackagesUi } from "../../src/state/app-bridges";
import { createFileEvents } from "../../src/state/file-events-bridge";
import { WorkStatusContextSection } from "../../src/ui/work-status-context-section";

const DIRECTORY = "/work/alpha";
const SESSION = "ses_images";
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
installScreenProviders(DIRECTORY);

type Named = { name: string; key: string; message: string };
const stored: Named[] = [
  { name: "newest.png", key: "a", message: "msg_2" },
  { name: "middle.png", key: "b", message: "msg_2" },
  { name: "middle-again.png", key: "b", message: "msg_1" },
  { name: "oldest.png", key: "c", message: "msg_1" },
];
const images = signal<Named[]>([]);
const refusesList = signal(false);
const reads = signal<string[]>([]);
let onNextRead: (() => void) | undefined;
const assetOf = ({ name, key, message }: Named) => ({
  id: `${message}:file:${name}`, key, sessionID: SESSION, messageID: message, type: "image", name, mime: "image/png", bytes: 70,
  blobID: `blob_${name}`, time: { created: 1, updated: 1 },
});
const json = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "application/json" } });
const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const { pathname, searchParams } = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid");
  if (pathname.endsWith(`/session/${SESSION}/asset`)) {
    if (refusesList()) return json("{}", 500);
    const counted = searchParams.get("counts") === "true";
    const count = new Set(images().map(({ key }) => key)).size;
    return json(JSON.stringify({ data: counted ? [] : images().map(assetOf), cursor: {}, ...(counted && { counts: { image: count } }) }));
  }
  if (pathname.includes("/blob/")) {
    const name = /blob_([\w.-]+)/.exec(pathname)?.[1] ?? "";
    reads.update((names) => [...names, name]);
    onNextRead?.();
    onNextRead = undefined;
    return new Response(Uint8Array.from(atob(PIXEL), (char) => char.charCodeAt(0)), { status: 200, headers: { "Content-Type": "application/octet-stream" } });
  }
  return nativeFetch(input, init);
};

function App() {
  bridgePackagesUi();
  useUIStore.setState({ workStatusExpandedSections: { "context-sources": true } });
  const revealed = signal("");
  const events = createFileEvents();
  const announce = () => events.apply([{
    kind: "session.asset.added",
    data: JSON.stringify({ sessionID: SESSION, eventCreated: 1, eventLocation: { directory: DIRECTORY }, asset: assetOf(stored[0]) }),
  }]);
  const gallery = createWorkStatusImageGallery({
    sessionId: () => SESSION, directory: () => DIRECTORY, visible: () => true, hasSources: () => false, revert: () => undefined,
  });
  const button = (id: string, run: () => void) => <View testID={id} role="button" accessibilityLabel={id} onPress={run}><Text>{id}</Text></View>;
  return (
    <View class="h-[800px] w-[390px]">
      <Text>{`reads:${[...new Set(reads())].sort().join("|")}`}</Text>
      <Text>{`revealed:${revealed()}`}</Text>
      {button("add", () => { images.set(stored); announce(); })}
      {button("arrive", () => {
        onNextRead = () => {
          images.update((shown) => [{ name: "late.png", key: "d", message: "msg_3" }, ...shown]);
          announce();
        };
      })}
      {button("clear", () => { images.set([]); announce(); })}
      {button("refuse", () => { refusesList.set(true); announce(); })}
      {button("allow", () => refusesList.set(false))}
      <WorkStatusContextSection
        testID="context" sessionId={SESSION} directory={DIRECTORY}
        images={(() => { const shown = gallery(); return shown && { ...shown, onReveal: revealed.set }; })()}
      />
    </View>
  );
}

mount(App);

import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";

import { CardRow } from "../../src/chat/CardRow";
import type { Row } from "../../src/chat/rows";
import { initializeLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { Toaster } from "../../src/ui/sonner";

void initializeLocale();

const SESSION = "ses_cards";
const sent = signal<string[]>([]);
const refuse = signal(host.params.refuse === "true");

const nativeFetch = globalThis.fetch;
globalThis.fetch = async (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  const json = <T,>(body: T, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  if (url.includes("/secret/fields")) {
    return json({ fields: host.params.kind === "run" ? ["PHOTO_KEY"] : [], reused: [], saved: host.params.kind === "forget" ? ["PHOTO_KEY"] : [], canSave: true, canSaveGlobally: true });
  }
  if (!url.includes("/secret/answer")) return nativeFetch(input, init);
  sent.update((before) => [...before, String(init?.body)]);
  return refuse() ? json({ error: "The card is no longer open" }, 409) : json({ ok: true });
};

const inputs = {
  request: { action: "secret.request", parameters: { label: "Photo service key", reason: "It reads the photos." } },
  run: { action: "secret.run", parameters: { program: "photos", reason: "It reads the photos.", inputs: [{ env: "PHOTO_KEY", label: "Photo key" }] } },
  forget: { action: "secret.forget", parameters: { saved: true } },
};
const kind = host.params.kind === "run" || host.params.kind === "forget" ? host.params.kind : "request";
const callWaits = () => useGlobalBlockingRequestsStore.setState({
  bySession: new Map([[SESSION, { directory: "/p", permissions: [], forms: [], pages: [{ id: "call_1", sessionID: SESSION, title: "Secret" }] }]]),
});
callWaits();

type Card = Extract<Row, { kind: "card" }>;
const cardAt = (start: number): Card => ({
  kind: "card", key: "card:call", turnId: "t1", partId: "call", providerId: null, modelId: null, waits: true,
  part: { type: "tool", id: "call", messageID: "a1", tool: "openchamber_secret", callID: "call_1", state: { status: "running", input: structuredClone(inputs[kind]), time: { start } } },
});
const row = signal(cardAt(1));
const waited = signal<string[]>([]);

mount(() => (
  <View class="flex-1 bg-background p-4">
    <Button testID="update" label="Update the call" onPress={() => row.set(cardAt(row().part.state.status === "running" ? 2 : 1))} />
    <Button testID="accept" label="Accept answers" onPress={() => refuse.set(false)} />
    <Text>{`sent ${JSON.stringify(sent())}`}</Text>
    <Text>{`waited ${waited().join(" ")}`}</Text>
    <CardRow row={row} sessionId={() => SESSION} directory={() => "/p"} onWaiting={(_card, id) => waited.update((before) => [...before, id])} />
    <Toaster />
  </View>
));

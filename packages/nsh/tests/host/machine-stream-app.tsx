import { Storage, Text, mount } from "nsh";

const seen: string[] = [];
globalThis.fetch = async (input) => {
  seen.push(String(input));
  return new Response("data: x\n\n", { headers: { "content-type": "text/event-stream" } });
};
Object.defineProperty(globalThis, "location", { value: { origin: "http://nsh.invalid", href: "http://nsh.invalid/" }, configurable: true });

async function exercise() {
  const { bridgeFetch } = await import("../../src/host/fetch");
  const headers = { accept: "text/event-stream" };
  const machine = await bridgeFetch("/api/openchamber/sessions/ses_1/tool-events?heartbeat=25000", { headers });
  await Storage.setItem("machine", await machine.text());
  await Storage.setItem("page", JSON.stringify(seen));
  await Storage.setItem("done", "yes");
}

void exercise();
mount(() => <Text>machine stream</Text>);

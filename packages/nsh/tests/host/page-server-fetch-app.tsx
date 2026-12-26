import { mount, Storage, Text, View } from "nsh";

import { sent } from "./page-server-fetch-browser";
import "../../src/host/install";
import { askDirectlyFromNow, askPageServerDirectly } from "../../src/host/fetch";

async function step(name: string, run: () => Promise<string>) {
  const result = await run().catch((error: Error) => `error ${error.name}: ${error.message}`);
  await Storage.setItem(name, result);
}

async function exercise() {
  Object.defineProperty(globalThis, "location", { value: { origin: "https://page.test" }, configurable: true });
  Object.defineProperty(globalThis, "origin", { value: "https://page.test", configurable: true });
  const read = async () => {
    const response = await fetch("/api/config", { headers: { "x-opencode-directory": "/repo", "x-other": "stays" } });
    return `${response.status} ${JSON.stringify(await response.json())}`;
  };
  await step("untold", read);
  askPageServerDirectly("https://page.test/");
  await step("early", read);
  askDirectlyFromNow();
  askPageServerDirectly("https://elsewhere.test");
  await step("elsewhere", read);
  askPageServerDirectly("https://page.test/");
  await step("own", read);
  await step("models", async () => {
    const list = await (await fetch("/api/openchamber/models-metadata")).json();
    return `${JSON.stringify(list)} ${list.a.models.m.limit === list.b.models.n.limit}`;
  });
  await step("write", async () => new TextDecoder().decode(await (await fetch("/api/write", { method: "POST", headers: { "content-type": "text/plain" }, body: "written" })).arrayBuffer()));
  await step("moved", async () => `${(await fetch("/api/moved")).status}`);
  await step("missing", async () => `${(await fetch("/api/missing")).status}`);
  await step("aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await fetch("/api/config", { signal: controller.signal });
    return "sent";
  });
  await Storage.setItem("sent", sent.join("; "));
  await Storage.setItem("done", "yes");
}

export function PageServerFetchApp() {
  void exercise();
  return <View testID="fixture"><Text>page server</Text></View>;
}

mount(() => <PageServerFetchApp />);

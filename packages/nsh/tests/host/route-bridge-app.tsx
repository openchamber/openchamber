import { Storage, Text, View, mount } from "nsh";

import "../../src/host/install";

async function step(name: string, run: () => Promise<string>) {
  const result = await run().catch((error: Error) => `error ${error.name}: ${error.message}`);
  await Storage.setItem(name, result);
}

async function exercise() {
  Object.defineProperty(globalThis, "location", { value: { origin: "http://nsh.invalid" }, configurable: true });
  await step("read", async () => {
    const response = await fetch("/api/config/settings?directory=%2Frepo", { headers: { "x-opencode-directory": "/repo", authorization: "Bearer from-js" } });
    return `${response.status} ${response.headers.get("content-type")} ${JSON.stringify(await response.json())}`;
  });
  await step("models", async () => {
    const response = await fetch("/api/openchamber/models-metadata");
    const list = await response.json();
    return `${response.status} ${JSON.stringify(list)} ${list.a.models.m.limit === list.b.models.n.limit}`;
  });
  await step("write", async () => {
    const response = await fetch("/api/session/abc", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Renamed" }) });
    return `${response.status} ${await response.text()}`;
  });
  await step("binary", async () => {
    const response = await fetch("/api/binary");
    return new Uint8Array(await response.arrayBuffer()).join(",");
  });
  for (const path of ["download", "incomplete"]) {
    await step(path, async () => {
      const response = await fetch(`/api/fs/raw?path=${path}&download=true`, { headers: { "x-opencode-directory": "/repo" } });
      return `${response.headers.get("content-length")} ${new Uint8Array(await response.arrayBuffer()).join(",")}`;
    });
  }
  await step("missing", async () => {
    const response = await fetch("/api/missing");
    return `${response.status} ${response.ok}`;
  });
  await step("lost", async () => {
    await fetch("/api/lost?path=%2Frepo");
    return "answered";
  });
  await step("lostWrite", async () => {
    await fetch("/api/lost", { method: "POST", body: "x" });
    return "answered";
  });
  await step("unconnected", async () => {
    await fetch("/api/unconnected");
    return "answered";
  });
  await step("aborted", async () => {
    const controller = new AbortController();
    controller.abort();
    await fetch("/api/config", { signal: controller.signal });
    return "sent";
  });
  await step("absolute", async () => {
    const response = await fetch("http://nsh.invalid/api/session/abc/message?directory=%2Frepo", { headers: { "x-opencode-directory": "/repo" } });
    return `${response.status}`;
  });
  await step("request", async () => {
    const response = await fetch(new Request("http://nsh.invalid/api/session/abc", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "From a Request" }) }));
    return `${response.status} ${await response.text()}`;
  });
  const abortedRequest = () => {
    const controller = new AbortController();
    controller.abort();
    return new Request("http://nsh.invalid/api/session/abc", { signal: controller.signal });
  };
  await step("requestAborted", async () => {
    await fetch(abortedRequest());
    return "sent";
  });
  await step("requestDetached", async () => {
    const response = await fetch(abortedRequest(), { signal: null });
    return `${response.status} ${await response.text()}`;
  });
  await step("elsewhere", async () => {
    const response = await fetch("https://example.test/health");
    return `${response.status} ${await response.text()}`;
  });
  await Storage.setItem("done", "yes");
}

export function RouteBridgeApp() {
  void exercise();
  return (
    <View testID="fixture">
      <Text>route bridge</Text>
    </View>
  );
}

mount(RouteBridgeApp);

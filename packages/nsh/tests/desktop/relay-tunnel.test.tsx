import { expect, open, test } from "nsh/test";

test("what the relay answers reaches the page's connection, as an ArrayBuffer too", async () => {
  const posted: string[] = [];
  const app = await open("./relay-tunnel-app.tsx", {
    platform: "macos",
    modules: {
      "openchamber-native": {
        "DevTunnel.relayPost": (window: string, connection: string, kind: string, data: Uint8Array) => {
          posted.push(`${window} ${connection} ${kind} ${Object.values(data).join(",")}`);
          return null;
        },
      },
    },
  });
  await app.press("id:answer");
  await app.waitUntil(() => posted.length === 4);
  expect(posted).toEqual(["main one ready ", "main one data 104,105", "main one data 104,105", "main one close "]);
});

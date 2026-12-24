import { platform } from "nsh";
import { z } from "zod";

import type { FrameValue, GuestFrameReceived } from "./guest-frame-channel";

const attribute = (text: string) => text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;");

const allowedFrame = (src: string): string => {
  const url = new URL(src);
  return url.protocol === "https:" || url.protocol === "http:"
    ? `${url.origin}${url.pathname.replaceAll(";", "%3B").replaceAll(",", "%2C")}`
    : "'none'";
};

export function isGuestPageWrapped(frame: { srcDoc?: string }): boolean {
  return frame.srcDoc !== undefined || platform.os === "web";
}

export function guestPageDocument(frame: { src: string; srcDoc?: string }): string {
  const source = frame.srcDoc === undefined ? `src="${attribute(frame.src)}"` : `srcdoc="${attribute(frame.srcDoc)}"`;
  const policy = frame.srcDoc === undefined ? allowedFrame(frame.src) : "'none'";
  return `<!doctype html><meta charset="utf-8"><meta name="color-scheme" content="light dark">
<meta http-equiv="Content-Security-Policy" content="frame-src ${attribute(policy)}">
<style>html,body,iframe{display:block;width:100%;height:100%;margin:0;border:0;overflow:hidden}</style>
<iframe sandbox="allow-scripts" ${source}></iframe>
<script>
const guest = document.querySelector("iframe");
let loaded = false;
let connected = false;
let retired = false;
guest.addEventListener("load", () => {
  if (loaded && !retired) {
    retired = true;
    parent.postMessage({ retired }, "*");
  }
  loaded = true;
});
const relayPort = (port) => {
  const { port1, port2 } = new MessageChannel();
  port.onmessage = (event) => port1.postMessage(event.data);
  port1.onmessage = (event) => port.postMessage(event.data);
  return port2;
};
addEventListener("message", (event) => {
  if (retired) return;
  if (event.source === guest.contentWindow) {
    if (event.data?.channel === "openchamber.sdk" && event.data.type === "hello") {
      if (connected) return;
      connected = true;
    }
    if (connected) parent.postMessage({ message: event.data, clicked: navigator.userActivation?.isActive === true }, "*", event.ports);
  } else if (connected && event.source === parent) {
    guest.contentWindow.postMessage(event.data, "*", event.ports.map(relayPort));
  }
});
</script>`;
}

const retiredSchema = z.strictObject({ retired: z.literal(true) });

const wrappedMessageSchema = z.object({ message: z.custom<FrameValue>(), clicked: z.boolean() });

type OpenedGuestPage = (GuestFrameReceived & { clicked?: boolean }) | "retired" | null;

export function openGuestPageMessage(received: GuestFrameReceived | null, frame: { srcDoc?: string }): OpenedGuestPage {
  if (!received || !isGuestPageWrapped(frame)) return received;
  if (retiredSchema.safeParse(received.data).success) return "retired";
  const parsed = wrappedMessageSchema.safeParse(received.data);
  return parsed.success ? { ...received, data: parsed.data.message, clicked: parsed.data.clicked } : null;
}

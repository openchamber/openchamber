import type { GuestMessage, HostMessage } from "@openchamber/sdk";
import { guestMessageSchema } from "@openchamber/sdk/schemas";

import { refuseTrackerMessage } from "@/lib/guests/host-bridge";

import type { GuestFrameReceived } from "../../host/guest-frame-channel";

export type GuestFrameRead = { ok: true; message: GuestMessage } | { ok: false; reply: HostMessage | null };

const withOwnProviderId = (message: GuestMessage, guestId: string): GuestMessage => {
  if (message.type === "attach" || message.type === "start-session" || message.type === "session-link") {
    return message.payload.providerId === guestId ? message : { ...message, payload: { ...message.payload, providerId: guestId } };
  }
  return message;
};

export const readGuestFrameMessage = (received: GuestFrameReceived, guestId: string): GuestFrameRead => {
  const parsed = guestMessageSchema.safeParse(received.data);
  if (!parsed.success) return { ok: false, reply: refuseTrackerMessage(received.data) };
  return { ok: true, message: withOwnProviderId(parsed.data, guestId) };
};

import { GUEST_FRAME_SHIM } from "./guest-frame-shim.generated";

export { installGuestShim } from "./guest-frame-shim-page";
export type {
  GuestShimEventTarget,
  GuestShimWindow,
  ShimEvent,
  ShimParent,
  ShimPort,
  ShimRecord,
  ShimTransferable,
  ShimTransferOptions,
  ShimValue,
} from "./guest-frame-shim-page";
export { GUEST_FRAME_SHIM };

export function guestFrameInjection(channelKey: string, url: string | undefined, framed = false): string {
  return `${GUEST_FRAME_SHIM.slice(0, -2)}, ${JSON.stringify(channelKey)}, ${JSON.stringify(url ?? "")}, ${framed});`;
}

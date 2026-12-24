import type { PairingTransportOptions } from "@/components/sections/remote-instances/pairingTransport";
import type { PairingSessionCreateResult } from "@/lib/api/types";

export const CONNECT_COMPUTER_ID = "connect-computer-dialog";

export const CONNECT_QR_PLACEHOLDER =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAABUAAAAVCAAAAACMfPpKAAAAH0lEQVR4nGNgYGD4//8/GslAiiimEIgkRXTUDVRyAwAyRNcpG6VgYwAAAABJRU5ErkJggg==";

export const connectPairingResult: PairingSessionCreateResult = {
  pairing: { id: "pair-1", secret: "s3cr3t-pairing-secret", fingerprint: null, expiresAt: "2099-12-10T15:00:00.000Z" },
  server: { label: "Studio Mac", serverId: "srv-1", candidates: [{
    type: "relay",
    relayUrl: "wss://relay.example/ws",
    serverId: "srv-1",
    hostEncPubJwk: { kty: "EC", crv: "P-256", x: "MKBCTNIcKUSDii11ySs3526iDZ8AiTo7Tu6KPAqv7D4", y: "4Etl6SRW2YiLUrN5vfvVHuhp7x8PxltmWWlbbM4IFyM" },
  }] },
};

const allTransports: PairingTransportOptions = { localUrl: "http://127.0.0.1:3000", lanUrl: "http://192.168.1.20:3000", relayAvailable: true };

export type ConnectComputerState = {
  id: string;
  direction: "ltr" | "rtl";
  options: PairingTransportOptions | null;
  startWithPhone?: boolean;
  remoteMachines: boolean;
};

export const connectComputerStates: readonly ConnectComputerState[] = [
  { id: "connect-computer-dialog-computer", direction: "ltr", options: allTransports, remoteMachines: true },
  { id: "connect-computer-dialog-phone", direction: "ltr", options: allTransports, startWithPhone: true, remoteMachines: true },
  { id: "connect-computer-dialog-phone-no-lan", direction: "ltr", options: { localUrl: "http://127.0.0.1:3000", lanUrl: null, relayAvailable: false }, startWithPhone: true, remoteMachines: true },
  { id: "connect-computer-dialog-phone-only", direction: "ltr", options: allTransports, remoteMachines: false },
  { id: "connect-computer-dialog-computer-no-address", direction: "ltr", options: { localUrl: "http://127.0.0.1:3000", lanUrl: null, relayAvailable: false }, remoteMachines: true },
  { id: "connect-computer-dialog-loading", direction: "ltr", options: null, remoteMachines: true },
  { id: "connect-computer-dialog-rtl", direction: "rtl", options: allTransports, startWithPhone: true, remoteMachines: true },
];

export const connectComputerState = (name: string | null | undefined): ConnectComputerState =>
  connectComputerStates.find((state) => state.id === name) ?? connectComputerStates[0];

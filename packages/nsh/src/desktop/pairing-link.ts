import { parsePairingConnectionPayload, type PairingEndpointCandidate } from "@/lib/connectionPayload";
import { connectLinkHeadersI18n } from "@/lib/i18n/messages/connect-link-headers.i18n";
import { maskedPairingHeaderLines, pairingHeaderOrigin } from "@/lib/pairingHeaders";

export type PairingPreview = { label: string; fingerprint: string; target: string; headerNames: string[] };

const MAX_ADDRESSES = 16;

function oneLine(text: string, limit: number): string {
  const line = text.replace(/[\p{C}\p{Z}\s]+/gu, " ").trim();
  return line.length > limit ? `${line.slice(0, limit).trimEnd()}…` : line;
}

function addressOf(raw: string): string {
  const url = new URL(raw);
  return `${url.protocol}//${url.host}${oneLine(url.pathname.replace(/\/+$/, ""), 60)}`;
}

function placeOf(candidate: PairingEndpointCandidate): string {
  return candidate.type === "relay" ? `${addressOf(candidate.relayUrl)} (relay, ${oneLine(candidate.serverId, 48)})` : addressOf(candidate.url);
}

const contactOf = (candidate: PairingEndpointCandidate): string =>
  candidate.type === "relay" ? JSON.stringify([candidate.relayUrl, candidate.serverId]) : candidate.url;

export function parsePairingLink(raw: string): PairingPreview | null {
  if (!URL.canParse(raw) || new URL(raw).searchParams.get("v") !== "2") return null;
  const payload = parsePairingConnectionPayload(raw);
  if (!payload) return null;
  const direct = payload.candidates.filter((candidate) => candidate.type !== "relay");
  const relays = payload.candidates.filter((candidate) => candidate.type === "relay");
  const reached = [...new Map([...direct, ...relays].map((candidate) => [contactOf(candidate), placeOf(candidate)])).values()];
  if (reached.length > MAX_ADDRESSES) return null;
  const origin = payload.headers ? pairingHeaderOrigin(payload.candidates) : null;
  return {
    label: oneLine(payload.label ?? "", 64) || "OpenChamber",
    fingerprint: oneLine(payload.fingerprint ?? "", 64),
    target: origin?.ok ? origin.origin : reached.join(", "),
    headerNames: Object.keys(payload.headers ?? {}),
  };
}

const promptMessages = new Map(Object.entries(connectLinkHeadersI18n));

export function pairingPrompt(locale: string, pairing: PairingPreview) {
  const label = pairing.fingerprint ? `${pairing.label} (${pairing.fingerprint})` : pairing.label;
  if (pairing.headerNames.length === 0) {
    return {
      title: "Connect to OpenChamber server?",
      description: `Connect to "${label}"?\n\nThis will add ${pairing.target} as a remote instance and route this app's activity through it. Only continue if you trust this server and started the connection yourself.`,
      confirm: "Connect",
      cancel: "Cancel",
    };
  }
  const messages = promptMessages.get(locale) ?? connectLinkHeadersI18n.en;
  return {
    title: messages["connectLink.headers.confirmTitle"],
    description: messages["connectLink.headers.confirmMessage"]
      .replace("{origin}", () => pairing.target)
      .replace("{headers}", () => maskedPairingHeaderLines(pairing.headerNames)),
    confirm: messages["connectLink.headers.confirmAction"],
    cancel: messages["connectLink.headers.cancel"],
  };
}

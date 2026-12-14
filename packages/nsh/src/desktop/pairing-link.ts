import { connectLinkHeadersI18n } from "@/lib/i18n/messages/connect-link-headers.i18n";
import { maskedPairingHeaderLines, pairingHeaderOrigin, pairingHeadersSchema } from "@/lib/pairingHeaders";
import { z } from "zod";

export type PairingPreview = { label: string; fingerprint: string; target: string; headerNames: string[] };

const candidateSchema = z.looseObject({
  type: z.string().catch(""),
  url: z.string().optional().catch(undefined),
  priority: z.number().refine(Number.isFinite).catch(100),
  serverId: z.string().optional().catch(undefined),
  relayUrl: z.string().optional().catch(undefined),
  hostEncPubJwk: z.looseObject({ kty: z.literal("EC"), crv: z.literal("P-256"), x: z.string(), y: z.string() }).optional().catch(undefined),
});

const payloadSchema = z.looseObject({
  v: z.literal(2),
  pairingId: z.string().trim().min(1),
  secret: z.string().trim().min(1),
  expiresAt: z.string().optional().catch(undefined),
  label: z.string().optional().catch(undefined),
  fingerprint: z.string().optional().catch(undefined),
  candidates: z.array(z.json()).catch([]),
  headers: z.json().optional(),
});

function parseUrl(raw: string): URL | null {
  try {
    return new URL(raw);
  } catch {
    return null;
  }
}

const BASE64URL = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";

function decodeBase64Url(text: string): string | null {
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of text.replace(/=+$/, "")) {
    const index = BASE64URL.indexOf(char === "+" ? "-" : char === "/" ? "_" : char);
    if (index < 0) return null;
    value = (value << 6) | index;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >> bits) & 0xff);
    }
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(new Uint8Array(bytes));
  } catch {
    return null;
  }
}

function directUrl(raw: string | undefined): string | null {
  const url = parseUrl((raw ?? "").trim());
  return url && (url.protocol === "http:" || url.protocol === "https:") ? url.toString().replace(/\/+$/, "") : null;
}

function preview(candidate: z.infer<typeof candidateSchema>): { direct: boolean; target: string; priority: number } | null {
  if (candidate.type === "lan" || candidate.type === "tunnel") {
    const url = directUrl(candidate.url);
    return url ? { direct: true, target: url, priority: candidate.priority } : null;
  }
  if (candidate.type === "relay") {
    const serverId = candidate.serverId?.trim() ?? "";
    const relay = parseUrl((candidate.relayUrl ?? "").trim());
    const relayOk = relay && (relay.protocol === "ws:" || relay.protocol === "wss:");
    return serverId && candidate.hostEncPubJwk && relayOk ? { direct: false, target: `relay://${serverId}`, priority: candidate.priority } : null;
  }
  return null;
}

export function parsePairingLink(raw: string, now = Date.now()): PairingPreview | null {
  const url = parseUrl(raw.trim());
  if (!url || url.protocol !== "openchamber:" || url.hostname !== "connect" || url.searchParams.get("v") !== "2") return null;
  const decoded = decodeBase64Url(url.searchParams.get("p")?.trim() ?? "");
  if (!decoded) return null;
  let json: z.infer<ReturnType<typeof z.json>>;
  try {
    json = z.json().parse(JSON.parse(decoded));
  } catch {
    return null;
  }
  const payload = payloadSchema.safeParse(json);
  if (!payload.success) return null;
  const { expiresAt } = payload.data;
  if (expiresAt?.trim()) {
    const expires = Date.parse(expiresAt);
    if (!Number.isFinite(expires) || expires <= now) return null;
  }
  const routes = payload.data.candidates.flatMap((entry) => {
    const candidate = candidateSchema.safeParse(entry);
    return candidate.success && preview(candidate.data) ? [candidate.data] : [];
  });
  const candidates = routes.flatMap((route) => preview(route) ?? []).sort((left, right) => left.priority - right.priority);
  if (candidates.length === 0) return null;
  const headers = pairingHeadersSchema.safeParse(payload.data.headers);
  if (!headers.success) return null;
  const origin = headers.data ? pairingHeaderOrigin(routes.map((route) => ({ type: route.type, url: route.url }))) : null;
  if (origin?.ok === false) return null;
  const preferred = candidates.find((candidate) => candidate.direct) ?? candidates[0];
  return {
    label: payload.data.label?.trim() || "OpenChamber",
    fingerprint: payload.data.fingerprint?.trim() ?? "",
    target: origin?.ok ? origin.origin : preferred.target,
    headerNames: Object.keys(headers.data ?? {}),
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

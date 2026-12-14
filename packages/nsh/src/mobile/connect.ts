import { platform } from "nsh";

export type ConnectStep = { step: string; ok: boolean; ms: number; detail: string };

export type Pairing = { pairingId: string; secret: string };

const trimSlash = (url: string) => url.replace(/\/+$/, "");

async function timed(step: string, run: () => Promise<{ ok: boolean; detail: string }>): Promise<ConnectStep> {
  const started = Date.now();
  try {
    const result = await run();
    return { step, ...result, ms: Date.now() - started };
  } catch (error) {
    return { step, ok: false, ms: Date.now() - started, detail: String(error) };
  }
}

export function parsePairingLink(link: string): (Pairing & { candidates: string[] }) | null {
  if (!link.startsWith("openchamber://connect?")) return null;
  const query = link.slice(link.indexOf("?") + 1);
  let params: Map<string, string>;
  try {
    params = new Map(
    query
      .split("&")
      .filter(Boolean)
      .map((part) => {
        const at = part.indexOf("=");
        return [decodeURIComponent(part.slice(0, at)), decodeURIComponent(part.slice(at + 1))] as const;
      }),
    );
  } catch {
    return null;
  }
  const pairingId = params.get("i");
  const secret = params.get("s");
  if (params.get("v") !== "3" || !pairingId || !secret) return null;
  const candidates = [params.get("l"), params.get("t")].filter((url): url is string => Boolean(url));
  return { pairingId, secret, candidates };
}

export async function connect(base: string, pairing?: Pairing): Promise<{ steps: ConnectStep[]; token: string | null }> {
  const url = trimSlash(base.trim());
  const steps: ConnectStep[] = [];
  let token: string | null = null;
  steps.push(
    await timed("health", async () => {
      const response = await fetch(`${url}/health`);
      return { ok: response.ok, detail: String(response.status) };
    }),
  );
  if (pairing) {
    steps.push(
      await timed("pairing redeem", async () => {
        const response = await fetch(`${url}/api/client-auth/pairing/redeem`, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            pairingId: pairing.pairingId,
            secret: pairing.secret,
            clientLabel: "OpenChamber Mobile",
            clientKind: "mobile",
            deviceName: "OpenChamber NSH",
            devicePlatform: platform.os === "android" ? "android" : "ios",
          }),
        });
        const body = await response.json().catch(() => null);
        token = response.ok ? body?.clientToken?.trim() || null : null;
        return { ok: token !== null, detail: `${response.status} token=${token ? "yes" : "no"}` };
      }),
    );
  }
  steps.push(
    await timed("auth session", async () => {
      const response = await fetch(`${url}/auth/session`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
      const body = await response.json().catch(() => null);
      return { ok: response.ok && body?.authenticated === true, detail: String(response.status) };
    }),
  );
  steps.push(
    await timed("sessions", async () => {
      const response = await fetch(`${url}/api/session`, { headers: token ? { authorization: `Bearer ${token}` } : {} });
      const body = await response.json().catch(() => null);
      const list = Array.isArray(body) ? body : body?.data ?? body?.sessions ?? body?.items;
      return { ok: response.ok && Array.isArray(list), detail: `${response.status} sessions=${Array.isArray(list) ? list.length : "unknown"}` };
    }),
  );
  return { steps, token };
}

import type { QuotaCredentialsProps } from "./quota-credentials";

type Status = { configured: boolean; secretMasked?: string };

export type QuotaCredentialsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: Pick<QuotaCredentialsProps, "providerId" | "providerName">;
  status: Status | "loading" | "error";
};

export const quotaCredentialsStates: readonly QuotaCredentialsState[] = [
  { id: "quota-credentials-cursor", width: 320, direction: "ltr", props: { providerId: "cursor", providerName: "Cursor" }, status: { configured: false } },
  { id: "quota-credentials-cursor-saved", width: 320, direction: "ltr", props: { providerId: "cursor", providerName: "Cursor" }, status: { configured: true, secretMasked: "cur•••" } },
  { id: "quota-credentials-exe", width: 350, direction: "ltr", props: { providerId: "exe-dev", providerName: "exe.dev" }, status: { configured: true } },
  { id: "quota-credentials-loading", width: 320, direction: "ltr", props: { providerId: "cursor", providerName: "Cursor" }, status: "loading" },
  { id: "quota-credentials-error", width: 320, direction: "ltr", props: { providerId: "zenmux", providerName: "ZenMux" }, status: "error" },
  { id: "quota-credentials-exe-narrow", width: 172, direction: "ltr", props: { providerId: "exe-dev", providerName: "exe.dev for the engineering team and test accounts" }, status: { configured: false } },
  { id: "quota-credentials-rtl", width: 200, direction: "rtl", props: { providerId: "zenmux", providerName: "حساب الفريق الهندسي لاستخدام رصيد ZenMux" }, status: { configured: true, secretMasked: "zen•••" } },
];

export const quotaCredentialsFixtureWidth = 1060;
export const quotaCredentialsReadPath = "/api/quota/credentials/";

export async function quotaCredentialsFixtureReply(state: QuotaCredentialsState, method: string, path: string) {
  if (method === "GET") {
    if (state.status === "loading") return new Promise<never>(() => {});
    if (state.status === "error") return { status: 503, body: {} };
    return { status: 200, body: state.status };
  }
  if (path.endsWith("/cursor/validate")) return new Promise<never>(() => {});
  if (path.endsWith("/validate")) return { status: 200, body: { valid: true } };
  if (method === "DELETE") return { status: 200, body: { configured: false } };
  if (state.status === "error") return { status: 400, body: { error: "Invalid credential" } };
  return { status: 200, body: { configured: true, secretMasked: "new•••" } };
}

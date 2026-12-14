import type { ExtensionQuotaProvider } from "@/lib/quota/extensionProviders";

export type QuotaProviderLogoState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    providerId: string;
    className?: string;
    tint?: boolean;
    extension?: Pick<ExtensionQuotaProvider, "id" | "icon">;
    customIcon?: "server";
  };
  packageIconReady?: boolean;
  imageLabel?: string;
  height: number;
};

export const QUOTA_LOGO_GUEST_ID = "quota-logo-fixture";

const longProviderId = "models.anthropic/مزود-الاستخدام-لفريق-الأبحاث-والتطوير-الدولي";

export const quotaProviderLogoStates: readonly QuotaProviderLogoState[] = [
  {
    id: "quota-provider-logo-base", width: 320, direction: "ltr", height: 16,
    props: { providerId: "claude", className: "size-4 shrink-0" },
    imageLabel: "claude logo",
  },
  {
    id: "quota-provider-logo-tint", width: 320, direction: "ltr", height: 13,
    props: { providerId: "codex", className: "size-[13px] shrink-0 text-muted-foreground", tint: true },
    imageLabel: "codex logo",
  },
  {
    id: "quota-provider-logo-extension-sprite", width: 320, direction: "ltr", height: 16,
    props: {
      providerId: "ext-sprite", className: "size-4 shrink-0 text-muted-foreground", tint: true,
      extension: { id: "ext-sprite", icon: "pulse" },
    },
  },
  {
    id: "quota-provider-logo-extension-fallback", width: 320, direction: "ltr", height: 16,
    props: {
      providerId: "ext-fallback", className: "size-4 shrink-0",
      extension: { id: "ext-fallback", icon: "not-an-icon" },
    },
  },
  {
    id: "quota-provider-logo-package", width: 320, direction: "ltr", height: 20,
    props: {
      providerId: "ext-package", className: "h-5 w-5 shrink-0 text-muted-foreground",
      extension: { id: "ext-package", icon: "icons/usage.svg" },
    },
    packageIconReady: true,
  },
  {
    id: "quota-provider-logo-package-unavailable", width: 320, direction: "ltr", height: 20,
    props: {
      providerId: "ext-package-unavailable", className: "h-5 w-5 shrink-0",
      extension: { id: "ext-package-unavailable", icon: "icons/missing.svg" },
    },
  },
  {
    id: "quota-provider-logo-extension-missing", width: 320, direction: "ltr", height: 16,
    props: { providerId: "ext-unregistered", className: "size-4 shrink-0", customIcon: "server" },
  },
  {
    id: "quota-provider-logo-empty", width: 320, direction: "ltr", height: 0,
    props: { providerId: "" },
  },
  {
    id: "quota-provider-logo-narrow", width: 24, direction: "ltr", height: 16,
    props: { providerId: "gemini", className: "h-4 w-4 flex-shrink-0" },
    imageLabel: "gemini logo",
  },
  {
    id: "quota-provider-logo-rtl", width: 320, direction: "rtl", height: 20,
    props: { providerId: longProviderId, className: "h-5 w-5 shrink-0" },
    imageLabel: `${longProviderId} logo`,
  },
];

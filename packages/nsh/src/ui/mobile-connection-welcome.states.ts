import type { MobileConnectionNotice } from "@/apps/MobileConnectionsView";

export const mobileConnectionWelcomeLocale = "ar";

export type MobileConnectionWelcomeState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { notice?: MobileConnectionNotice | null };
};

export const mobileConnectionWelcomeStates: readonly MobileConnectionWelcomeState[] = [
  { id: "mobile-connection-welcome-base", width: 320, direction: "ltr", props: {} },
  {
    id: "mobile-connection-welcome-unreachable-narrow",
    width: 250,
    direction: "ltr",
    props: { notice: { kind: "unreachable", label: "Studio" } },
  },
  {
    id: "mobile-connection-welcome-relay-limit",
    width: 350,
    direction: "ltr",
    props: { notice: { kind: "relay-limit", label: "Studio Remote Build and Integration Workstation" } },
  },
  {
    id: "mobile-connection-welcome-auth-expired-rtl",
    width: 300,
    direction: "rtl",
    props: { notice: { kind: "auth-expired", label: "محطة العمل" } },
  },
];

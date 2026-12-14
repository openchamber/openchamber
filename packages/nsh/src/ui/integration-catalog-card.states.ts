import type { IntegrationCatalogStatusTone } from "./integration-catalog-card";

const PREFIX = "integration-catalog-card";

type StateProps = {
  settingsItem?: string;
  name: string;
  keepDescriptionWhenNarrow?: boolean;
  statusTone: IntegrationCatalogStatusTone;
  open: boolean;
};

export type IntegrationCatalogCardState = {
  id: string;
  width: number;
  inset?: number;
  direction: "ltr" | "rtl";
  props: StateProps;
  badge?: boolean;
  action?: "enabled" | "disabled";
};

const DEFAULT_PROPS: StateProps = {
  name: "GitHub",
  statusTone: "neutral",
  open: false,
};

export const integrationCatalogCardStates: readonly IntegrationCatalogCardState[] = [
  {
    id: `${PREFIX}-base`, width: 480, direction: "ltr", action: "enabled",
    props: { ...DEFAULT_PROPS, settingsItem: "integrations.source-control.github" },
  },
  {
    id: `${PREFIX}-open`, width: 480, direction: "ltr", action: "disabled",
    props: { ...DEFAULT_PROPS, open: true, statusTone: "warning" },
  },
  {
    id: `${PREFIX}-empty`, width: 448, inset: 24, direction: "ltr",
    props: { ...DEFAULT_PROPS, open: true, statusTone: "success" },
  },
  {
    id: `${PREFIX}-narrow`, width: 320, direction: "ltr",
    props: DEFAULT_PROPS,
  },
  {
    id: `${PREFIX}-narrow-with-description`, width: 320, direction: "ltr", badge: true,
    props: { ...DEFAULT_PROPS, keepDescriptionWhenNarrow: true, statusTone: "success" },
  },
  {
    id: `${PREFIX}-rtl`, width: 448, direction: "rtl",
    props: { ...DEFAULT_PROPS, name: "خدمة إدارة المشاريع ومتابعة طلبات الفريق ومراجعة التغييرات", statusTone: "warning" },
  },
];

export const integrationCatalogCardStatusKeys = {
  success: "settings.integrations.tracker.status.connected",
  warning: "settings.integrations.tracker.status.waiting",
  neutral: "settings.integrations.tracker.status.notConnected",
} as const;

export const integrationCatalogCardRtlCopy = {
  description: "اربط حساب GitHub لطلبات السحب والمشكلات.",
  status: "أكمل تسجيل الدخول في علامة تبويب المتصفح التي فُتحت للتو.",
};

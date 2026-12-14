export type LinkedItemOpenControlState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  url: string;
  isExternalHttpUrl?: boolean;
  dimmed?: boolean;
};

export const linkedItemOpenControlStates: readonly LinkedItemOpenControlState[] = [
  { id: "linked-item-open-control-web", width: 320, direction: "ltr", url: "https://example.com/openchamber", isExternalHttpUrl: true },
  { id: "linked-item-open-control-app", width: 320, direction: "ltr", url: "linear://issue/ABC-1", isExternalHttpUrl: false },
  { id: "linked-item-open-control-empty", width: 320, direction: "ltr", url: "" },
  { id: "linked-item-open-control-invalid", width: 320, direction: "ltr", url: "https://[invalid" },
  { id: "linked-item-open-control-dimmed", width: 320, direction: "ltr", url: "http://example.com/openchamber", isExternalHttpUrl: true, dimmed: true },
  { id: "linked-item-open-control-narrow", width: 32, direction: "ltr", url: "https://example.com/مشروعات/المستندات-المتعلقة-بطلب-التغيير-في-المشروع", isExternalHttpUrl: true },
  { id: "linked-item-open-control-rtl", width: 320, direction: "rtl", url: "linear://issue/التغييرات-المطلوبة-في-المشروع", isExternalHttpUrl: false },
];

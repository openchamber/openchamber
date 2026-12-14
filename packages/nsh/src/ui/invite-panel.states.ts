export const INVITE_EXPIRES_AT = Date.UTC(2026, 11, 10, 14, 30);

export const INVITE_LINK = "https://openchamber.example/join#invite=7f3a9c2e-1b4d-4e8f-9a6b-2c5d8e1f0a3b";

export type InvitePanelState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  open: boolean;
  busy: boolean;
  withoutLink?: boolean;
};

export const invitePanelStates: readonly InvitePanelState[] = [
  { id: "invite-panel-closed", width: 420, direction: "ltr", open: false, busy: false },
  { id: "invite-panel-closed-busy", width: 420, direction: "ltr", open: false, busy: true },
  { id: "invite-panel-open", width: 420, direction: "ltr", open: true, busy: false },
  { id: "invite-panel-open-busy", width: 420, direction: "ltr", open: true, busy: true },
  { id: "invite-panel-no-code", width: 420, direction: "ltr", open: true, busy: false, withoutLink: true },
  { id: "invite-panel-narrow", width: 220, direction: "ltr", open: true, busy: false },
  { id: "invite-panel-rtl", width: 420, direction: "rtl", open: true, busy: false },
];

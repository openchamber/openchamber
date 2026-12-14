import { LEAD_BOT_KEYS, LEAD_COLOR_KEYS } from "@/lib/leadAvatar";
import type { LeadAvatar } from "@/lib/leadAvatar";

export type LeadAvatarIconState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  avatar: LeadAvatar;
  className: string;
  pick?: { avatar: LeadAvatar; current: boolean };
  labelKey?: "sessions.sidebar.session.leadMark" | "sessions.sidebar.session.menuHint.leadAppearance";
};

const stored: LeadAvatar = { icon: "crown", color: "number" };
const picked: LeadAvatar = { icon: "wizard", color: null };

export const leadAvatarIconStates: readonly LeadAvatarIconState[] = [
  ...LEAD_BOT_KEYS.map((icon): LeadAvatarIconState => ({
    id: `lead-avatar-icon-face-${icon}`, width: 120, direction: "ltr", avatar: { icon, color: null }, className: "size-4",
  })),
  ...LEAD_COLOR_KEYS.map((color): LeadAvatarIconState => ({
    id: `lead-avatar-icon-color-${color}`, width: 120, direction: "ltr", avatar: { icon: "antenna", color }, className: "size-4",
  })),
  { id: "lead-avatar-icon-custom", width: 120, direction: "ltr", avatar: { icon: "antenna", color: "#8e4ec6" }, className: "size-4" },
  { id: "lead-avatar-icon-picked", width: 120, direction: "ltr", avatar: stored, pick: { avatar: picked, current: true }, className: "size-4" },
  { id: "lead-avatar-icon-stale", width: 120, direction: "ltr", avatar: stored, pick: { avatar: picked, current: false }, className: "size-4" },
  { id: "lead-avatar-icon-narrow", width: 24, direction: "ltr", avatar: stored, className: "h-3.5 w-3.5", labelKey: "sessions.sidebar.session.leadMark" },
  { id: "lead-avatar-icon-rtl", width: 120, direction: "rtl", avatar: picked, className: "me-1 size-3 shrink-0", labelKey: "sessions.sidebar.session.menuHint.leadAppearance" },
];

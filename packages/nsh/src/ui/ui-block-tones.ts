import { context } from "nsh";

import type { tones } from "@/components/chat/uiBlocks/catalog";

import { phoneSurface } from "../host/phone-surface";

type Tone = (typeof tones)[number];

export const toneText = {
  neutral: "text-muted-foreground",
  info: "text-status-info",
  success: "text-status-success",
  warning: "text-status-warning",
  error: "text-status-error",
} satisfies Record<Tone, string>;

export const toneFill = {
  neutral: "bg-oc-tile",
  info: "bg-status-info-background",
  success: "bg-status-success-background",
  warning: "bg-status-warning-background",
  error: "bg-status-error-background",
} satisfies Record<Tone, string>;

export const badgeTone = {
  neutral: "bg-foreground/6 text-muted-foreground",
  info: "bg-status-info/15 text-status-info-text",
  success: "bg-status-success/15 text-status-success-text",
  warning: "bg-status-warning/15 text-status-warning-text",
  error: "bg-status-error/15 text-status-error-text",
} satisfies Record<Tone, string>;

export const inlineBadgeTone = {
  neutral: "text-muted-foreground",
  info: "text-status-info-text",
  success: "text-status-success-text",
  warning: "text-status-warning-text",
  error: "text-status-error-text",
} satisfies Record<Tone, string>;

export const META = "text-[12.5px] leading-[18px]";
export const MICRO = "text-[12px] leading-[17px]";
type BlockSurface = "reply" | "phoneReply" | "document";

export const surroundingText = {
  reply: "text-[14px] leading-[23px]",
  phoneReply: "text-[16px] leading-[26px]",
  document: "text-[16px] leading-[24px]",
} satisfies Record<BlockSurface, string>;

export const BADGE = "w-fit self-start flex-row items-center rounded-full font-medium whitespace-nowrap";
export const badgeSize = {
  reply: "px-[0.355625rem] py-[0.044375rem] text-[11.375px] leading-[16.49px]",
  phoneReply: "px-[0.40625rem] py-[0.050625rem] text-[13px] leading-[18.85px]",
  document: "px-[0.40625rem] py-[0.050625rem] text-[13px] leading-[18.85px]",
} satisfies Record<BlockSurface, string>;
export const SurfaceContext = context<BlockSurface>("document");

export const blockSurface = (hostKind: "page" | "reply" | undefined): BlockSurface => {
  if (hostKind !== "reply") return "document";
  return phoneSurface() ? "phoneReply" : "reply";
};

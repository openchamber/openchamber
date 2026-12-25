import { touchType } from "../host/touch-type";

const DESKTOP = {
  "ui-header": "text-[14px] leading-[20px]",
  "ui-label": "text-[13.5px] leading-[20px]",
  meta: "text-[12.5px] leading-[18px]",
  micro: "text-[12px] leading-[17px]",
} as const;

export const typography = (name: keyof typeof DESKTOP) => (touchType() ? "text-[16px] leading-[23px]" : DESKTOP[name]);

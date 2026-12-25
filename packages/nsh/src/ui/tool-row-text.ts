import { platform } from "nsh";

import { phoneSurface } from "../host/phone-surface";

export const toolRowText = () => `${phoneSurface() ? "text-[14px]" : "text-[12.5px]"} leading-5 sm:leading-6 tracking-normal`;

export const ROW_ICON_BUTTON_CLASS = "h-4 w-4 max-[1025px]:pointer-coarse:w-9 shrink-0 items-center justify-center text-tools-icon opacity-60 transition-opacity hover:opacity-100 focus-visible:opacity-100";
export const ROW_ICON_HIT_SLOP = platform.idiom === "phone" || platform.idiom === "pad" ? { top: 10, bottom: 10 } : undefined;

export const META_TEXT = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px]";
export const TOOL_SURFACE_META_TEXT = "text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[20px]";
export const PROSE_META_TEXT = "text-[12.5px] leading-[20px] max-[1025px]:pointer-coarse:text-[14px] max-[1025px]:pointer-coarse:leading-[23px]";

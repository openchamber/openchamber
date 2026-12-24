import { phoneSurface } from "../host/phone-surface";

export const toolRowText = () => `${phoneSurface() ? "text-[14px]" : "text-[12.5px]"} leading-5 sm:leading-6 tracking-normal`;

export const META_TEXT = "text-[12.5px] leading-[18px] pointer-coarse:text-[16px] pointer-coarse:leading-[23px]";
export const TOOL_SURFACE_META_TEXT = "text-[12.5px] leading-[18px] pointer-coarse:text-[14px] pointer-coarse:leading-[20px]";
export const PROSE_META_TEXT = "text-[12.5px] leading-[18px] pointer-coarse:text-[14px] pointer-coarse:leading-[23px]";

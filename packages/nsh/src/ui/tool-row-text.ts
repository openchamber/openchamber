import { phoneSurface } from "../host/phone-surface";

export const toolRowText = () => `${phoneSurface() ? "text-[14px]" : "text-[12.5px]"} leading-5 sm:leading-6 tracking-normal`;

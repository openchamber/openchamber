import { iconsAToL } from "./icons-a-l";
import { iconsMToZ } from "./icons-m-z";

export const icons = { ...iconsAToL, ...iconsMToZ };

export type IconName = keyof typeof icons;

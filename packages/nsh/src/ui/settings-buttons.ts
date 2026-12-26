import { context } from "nsh";
import type { Accessor } from "nsh";

export const SettingsButtons = context<Accessor<boolean>>(() => false);

import { platform } from "nsh";
import { isAvailable } from "nsh/desktop";

export const desktopWindowsAvailable = isAvailable && platform.os !== "web";

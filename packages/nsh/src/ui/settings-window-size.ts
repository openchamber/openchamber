import { windowSize } from "nsh";

export const settingsWindowWidth = () => Math.min(windowSize().width * 0.9, 1200);
export const settingsWindowHeight = () => Math.min(windowSize().height * 0.85, 900);

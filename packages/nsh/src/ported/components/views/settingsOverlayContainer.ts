import { create } from "zustand";
import type { ViewRef } from "nsh";

export const useSettingsOverlayContainer = create<{ container: ViewRef | null }>(() => ({ container: null }));

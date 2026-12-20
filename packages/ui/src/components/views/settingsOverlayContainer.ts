import { create } from 'zustand';

export const useSettingsOverlayContainer = create<{ container: HTMLElement | null }>(() => ({ container: null }));

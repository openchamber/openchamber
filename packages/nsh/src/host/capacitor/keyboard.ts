import { effect, Keyboard as NativeKeyboard, keyboardFrame, untracked } from "nsh";

import { unimplemented, type PluginListenerHandle } from "./core";

type KeyboardInfo = { keyboardHeight: number };

type KeyboardEvents = {
  keyboardWillShow: KeyboardInfo;
  keyboardDidShow: KeyboardInfo;
  keyboardWillHide: undefined;
  keyboardDidHide: undefined;
};

type KeyboardListeners = { [Name in keyof KeyboardEvents]: Set<(event: KeyboardEvents[Name]) => void> };

const listeners = {
  keyboardWillShow: new Set(),
  keyboardDidShow: new Set(),
  keyboardWillHide: new Set(),
  keyboardDidHide: new Set(),
} satisfies KeyboardListeners;

let shownHeight = untracked(keyboardFrame).height;

effect(() => {
  const { height } = keyboardFrame();
  untracked(() => {
    if (height === shownHeight) return;
    const closed = shownHeight > 0 && height === 0;
    shownHeight = height;
    if (height > 0) {
      for (const listener of [...listeners.keyboardWillShow]) listener({ keyboardHeight: height });
      for (const listener of [...listeners.keyboardDidShow]) listener({ keyboardHeight: height });
    } else if (closed) {
      for (const listener of [...listeners.keyboardWillHide]) listener(undefined);
      for (const listener of [...listeners.keyboardDidHide]) listener(undefined);
    }
  });
});

export const Keyboard = {
  async hide(): Promise<void> {
    NativeKeyboard.dismiss();
  },
  async show(): Promise<void> {
    throw unimplemented("Keyboard", "show");
  },
  async setAccessoryBarVisible(options: { isVisible: boolean }): Promise<void> {
    if (options.isVisible) throw unimplemented("Keyboard", "setAccessoryBarVisible");
  },
  async addListener<Name extends keyof KeyboardEvents>(event: Name, listener: (event: KeyboardEvents[Name]) => void): Promise<PluginListenerHandle> {
    const set = listeners[event];
    set.add(listener);
    return { remove: async () => void set.delete(listener) };
  },
};

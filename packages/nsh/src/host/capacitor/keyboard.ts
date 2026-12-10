import { effect, Keyboard as NativeKeyboard, keyboardFrame, untracked } from "nsh";

import { unimplemented, type PluginListenerHandle } from "./core";

type KeyboardInfo = { keyboardHeight: number };

type KeyboardEvents = {
  keyboardWillShow: KeyboardInfo;
  keyboardDidShow: KeyboardInfo;
  keyboardWillHide: undefined;
  keyboardDidHide: undefined;
};

const willShow = new Set<(event: KeyboardInfo) => void>();
const didShow = new Set<(event: KeyboardInfo) => void>();
const willHide = new Set<(event: undefined) => void>();
const didHide = new Set<(event: undefined) => void>();

const join = <Event>(set: Set<(event: Event) => void>) => (listener: (event: Event) => void) => {
  set.add(listener);
  return () => void set.delete(listener);
};

type KeyboardSubscribers = { [Name in keyof KeyboardEvents]: (listener: (event: KeyboardEvents[Name]) => void) => () => void };

const subscribers: KeyboardSubscribers = {
  keyboardWillShow: join(willShow),
  keyboardDidShow: join(didShow),
  keyboardWillHide: join(willHide),
  keyboardDidHide: join(didHide),
};

let shownHeight = untracked(keyboardFrame).height;

effect(() => {
  const { height } = keyboardFrame();
  untracked(() => {
    if (height === shownHeight) return;
    const closed = shownHeight > 0 && height === 0;
    shownHeight = height;
    if (height > 0) {
      for (const listener of [...willShow]) listener({ keyboardHeight: height });
      for (const listener of [...didShow]) listener({ keyboardHeight: height });
    } else if (closed) {
      for (const listener of [...willHide]) listener(undefined);
      for (const listener of [...didHide]) listener(undefined);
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
    const stop = subscribers[event](listener);
    return { remove: async () => stop() };
  },
};

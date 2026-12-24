import { effect, keymap } from "nsh";

type TitleActions = { cancel: () => void; save: () => void };

export function referenceTitleKeys(actions: TitleActions) {
  let release: (() => void) | undefined;
  let focused = false;
  const unbind = () => {
    release?.();
    release = undefined;
  };
  const bind = () => {
    unbind();
    release = keymap.bind(
      { escape: actions.cancel, "mod+enter": actions.save, enter: actions.save },
      { when: "always", forFocus: true, overFocused: true },
    );
  };
  effect(() => unbind);
  return {
    onFocus: () => {
      focused = true;
      bind();
    },
    onBlur: () => {
      focused = false;
      unbind();
    },
    onComposingChange: (composing: boolean) => {
      if (composing) unbind();
      else if (focused) bind();
    },
  };
}

import { cleanup, context } from "nsh";

/** What a dialog can give the keyboard focus as it opens. */
export type DialogFocusTarget = {
  focus(): void;
  /** False while it cannot take the focus (a disabled field), which React's choice skips. */
  available?: () => boolean;
};

type DialogFocusScope = {
  /** A control the app asked to have the focus (React's `autoFocus` on a button). */
  preferred: (target: DialogFocusTarget) => () => void;
  /** A text field: the first one takes the focus, as React's dialog's default initial focus. */
  field: (target: DialogFocusTarget) => () => void;
};

export const DialogFocusScopeContext = context<DialogFocusScope | null>(null);

function registrar(kind: keyof DialogFocusScope): (target: DialogFocusTarget | null) => void {
  const scope = DialogFocusScopeContext();
  if (!scope) return () => {};
  let remove: (() => void) | null = null;
  cleanup(() => remove?.());
  return (target) => {
    remove?.();
    remove = target ? scope[kind](target) : null;
  };
}

/** Registers a text field with the dialog it is in; call in the component's body and
 * hand the returned function the field's ref. Outside a dialog it does nothing. */
export function dialogTextField(): (target: DialogFocusTarget | null) => void {
  return registrar("field");
}

/** Registers a control as the one the dialog it is in focuses as it opens (React's
 * `autoFocus` on an element inside a dialog). */
export function dialogPreferredFocus(): (target: DialogFocusTarget | null) => void {
  return registrar("preferred");
}

/** The dialog's choice as it opens, as React's DialogContent makes it: what the app
 * named, else a control asked for, else the first text field, else the dialog's box. */
export function initialFocusTarget(options: {
  named: DialogFocusTarget | null | undefined;
  preferred: readonly DialogFocusTarget[];
  fields: readonly DialogFocusTarget[];
  box: DialogFocusTarget | null;
}): DialogFocusTarget | null {
  const usable = (target: DialogFocusTarget) => target.available?.() !== false;
  return options.named ?? options.preferred.find(usable) ?? options.fields.find(usable) ?? options.box;
}

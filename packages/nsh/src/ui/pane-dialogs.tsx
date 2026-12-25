import { context, effect } from "nsh";
import type { JSX } from "nsh";

export type PaneDialogsHost = (dialogs: JSX.Element) => () => void;

export const PaneDialogsContext = context<PaneDialogsHost | null>(null);

export function PaneDialogs(props: { children: JSX.Element }) {
  const host = PaneDialogsContext();
  if (!host) return <>{props.children}</>;
  const dialogs = <>{props.children}</>;
  effect(() => host(dialogs));
  return null;
}

import { context, effect } from "nsh";
import type { JSX } from "nsh";

import { drawnFor } from "../web/page/page-root";

export type PaneDialogsHost = (dialogs: JSX.Element) => () => void;

export const PaneDialogsContext = context<PaneDialogsHost | null>(null);

export function PaneDialogs(props: { children: JSX.Element }) {
  const host = PaneDialogsContext();
  if (!host) return <>{props.children}</>;
  const dialogs = drawnFor(host, () => <>{props.children}</>);
  effect(() => host(dialogs));
  return null;
}

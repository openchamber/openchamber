import { context, effect } from "nsh";
import type { JSX } from "nsh";

import { drawnFor } from "../web/page/page-root";
import { childrenMadeOnce } from "./children-made-once";

export type PaneDialogsHost = (dialogs: JSX.Element) => () => void;

export const PaneDialogsContext = context<PaneDialogsHost | null>(null);

export function PaneDialogs(props: { children: JSX.Element }) {
  const host = PaneDialogsContext();
  if (!host) return childrenMadeOnce(props);
  const dialogs = drawnFor(host, () => childrenMadeOnce(props));
  effect(() => host(dialogs));
  return null;
}

import type { Accessor } from "nsh";

import { memo } from "../../state/bind";

export function chatLeftOnScreen(chat: {
  session: () => string | null;
  findingPlace: () => boolean;
  showsPlaceholder: () => boolean;
  hasRows: () => boolean;
}): Accessor<string | null> {
  let session: string | null = null;
  let placed: string | null = null;
  let left: string | null = null;
  return memo(() => {
    const id = chat.session();
    if (id !== session) {
      if (placed === session) left = session;
      session = id;
    }
    if (!chat.findingPlace()) {
      placed = id;
      left = null;
    } else if (chat.showsPlaceholder() || !chat.hasRows()) {
      left = null;
    }
    return left;
  });
}

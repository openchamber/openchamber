import { cleanup, computed, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { canSavePermission } from "@/components/chat/permissionSummary";
import { shortcutRegistry } from "@/lib/shortcuts";
import type { PermissionReply, PermissionRequest } from "@/types/permission";

import { memo } from "../state/bind";

type AnsweringCard = { request: string; aside: boolean; buttonFocused: Accessor<boolean> };

export type PermissionKeysInput = {
  permission: () => PermissionRequest | undefined;
  aside?: boolean;
  unavailable: () => boolean;
  arrivedNow?: () => boolean;
  respond: (permission: PermissionRequest, reply: PermissionReply) => void;
};

export const sideChatFocused = signal(false);
const cards = signal<readonly AnsweringCard[]>([]);
const focusedNotes = signal<ReadonlySet<object>>(new Set());
const owner = computed(() => {
  const column = cards().filter((card) => card.aside === sideChatFocused());
  const last = column.at(-1);
  return column.find((card) => card.buttonFocused() && card.request === last?.request) ?? last;
});

export function answerPermissionKeys(input: PermissionKeysInput) {
  const buttonFocused = signal(false);
  const aside = input.aside ?? false;
  const noteHolder = {};
  const mine = signal<AnsweringCard | null>(null);
  const request = memo(() => {
    const permission = input.permission();
    return permission ? JSON.stringify([permission.sessionID, permission.id]) : null;
  });

  effect(() => {
    const id = request();
    if (id === null) return;
    const card: AnsweringCard = { request: id, aside, buttonFocused };
    untracked(() => {
      const twin = input.arrivedNow?.() ? cards().findIndex((other) => other.aside === aside && other.request === id) : -1;
      cards.set(twin < 0 ? [...cards(), card] : cards().toSpliced(twin, 0, card));
      mine.set(card);
    });
    cleanup(() => {
      cards.set(untracked(cards).filter((other) => other !== card));
      mine.set(null);
    });
  });

  const answers = memo(() => mine() !== null && owner() === mine() && focusedNotes().size === 0 && !input.unavailable());
  const saves = memo(() => answers() && canSavePermission(input.permission()?.save));
  const answer = (reply: PermissionReply) => {
    const permission = input.permission();
    if (!permission || !answers() || (reply === "always" && !saves())) return false;
    input.respond(permission, reply);
    return true;
  };
  effect(() => {
    if (!answers()) return;
    const once = shortcutRegistry.register("permission_allow_once", () => answer("once"));
    const deny = shortcutRegistry.register("permission_deny", () => answer("reject"));
    return () => { once(); deny(); };
  });
  effect(() => {
    if (!saves()) return;
    return shortcutRegistry.register("permission_allow_always", () => answer("always"));
  });

  const onNoteFocusChange = (focused: boolean) => {
    const held = untracked(focusedNotes);
    if (held.has(noteHolder) === focused) return;
    const next = new Set(held);
    if (focused) next.add(noteHolder);
    else next.delete(noteHolder);
    focusedNotes.set(next);
  };
  cleanup(() => onNoteFocusChange(false));

  return { onNoteFocusChange, onButtonFocusChange: (focused: boolean) => buttonFocused.set(focused) };
}

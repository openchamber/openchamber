import React from "react";

import type { PermissionReply, PermissionRequest } from "@/types/permission";

export type PermissionColumn = "main" | "pinned";

type PermissionShortcutAction = "permission_allow_once" | "permission_deny" | "permission_allow_always";
type PermissionShortcutBindings = Partial<Record<PermissionShortcutAction, string>>;

const DEFAULT_BINDINGS = {
  permission_allow_once: "alt+enter",
  permission_deny: "alt+backspace",
  permission_allow_always: "alt+shift+enter",
} satisfies Required<PermissionShortcutBindings>;

export function permissionShortcutReply(
  keystroke: string,
  canSave: boolean,
  bindings?: PermissionShortcutBindings,
): PermissionReply | null {
  const pressed = (action: PermissionShortcutAction) => {
    const binding = bindings?.[action] ?? DEFAULT_BINDINGS[action];
    return binding !== "" && binding !== "__unassigned__" && binding === keystroke;
  };
  if (pressed("permission_allow_once")) return "once";
  if (pressed("permission_deny")) return "reject";
  return canSave && pressed("permission_allow_always") ? "always" : null;
}

export type PermissionResponseHost = {
  respondToPermission: (sessionID: string, permissionID: string, response: PermissionReply) => Promise<void>;
  actionsUnavailable: () => boolean;
  shortcutBindings: () => PermissionShortcutBindings;
  subscribeShortcut: (handle: (column: PermissionColumn, keystroke: string) => boolean) => () => void;
};

export const PermissionResponseHostContext = React.createContext<PermissionResponseHost | null>(null);
export const PermissionResponseColumnContext = React.createContext<PermissionColumn>("main");

const activeCards = new WeakMap<PermissionResponseHost, { column: PermissionColumn }[]>();

export function usePermissionResponse(permission: PermissionRequest, onResponse?: (response: PermissionReply) => void) {
  const host = React.useContext(PermissionResponseHostContext);
  const column = React.useContext(PermissionResponseColumnContext);
  const [isResponding, setIsResponding] = React.useState(false);
  const [hasResponded, setHasResponded] = React.useState(false);
  const inFlight = React.useRef(false);
  const responded = React.useRef(false);
  const canSave = (permission.save?.length ?? 0) > 0;

  const respond = React.useCallback(async (response: PermissionReply) => {
    if (!host || host.actionsUnavailable() || inFlight.current || responded.current || (response === "always" && !canSave)) return;
    inFlight.current = true;
    setIsResponding(true);
    try {
      await host.respondToPermission(permission.sessionID, permission.id, response);
      responded.current = true;
      setHasResponded(true);
      onResponse?.(response);
    } catch (error) {
      console.error("[PermissionCard] Failed to respond to permission:", error);
    } finally {
      inFlight.current = false;
      setIsResponding(false);
    }
  }, [canSave, host, onResponse, permission.id, permission.sessionID]);

  const respondRef = React.useRef(respond);
  respondRef.current = respond;

  React.useEffect(() => {
    if (!host || hasResponded) return;
    const cards = activeCards.get(host) ?? [];
    activeCards.set(host, cards);
    const card = { column };
    cards.push(card);
    const unsubscribe = host.subscribeShortcut((target, keystroke) => {
      if (target !== column || cards.findLast((entry) => entry.column === target) !== card) return false;
      if (host.actionsUnavailable() || inFlight.current || responded.current) return false;
      const response = permissionShortcutReply(keystroke, canSave, host.shortcutBindings());
      if (!response) return false;
      void respondRef.current(response);
      return true;
    });
    return () => {
      unsubscribe();
      const index = cards.indexOf(card);
      if (index >= 0) cards.splice(index, 1);
    };
  }, [canSave, column, hasResponded, host, permission.id, permission.sessionID]);

  return { isResponding, hasResponded, respond };
}

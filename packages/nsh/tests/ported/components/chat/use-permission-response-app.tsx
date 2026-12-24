import { mount, signal, Storage, Text, View } from "nsh";

import type { PermissionRequest } from "@/types/permission";
import {
  PermissionResponseColumnContext,
  PermissionResponseHostContext,
  usePermissionResponse,
} from "../../../../src/ported/components/chat/usePermissionResponse";
import type { PermissionColumn, PermissionResponseHost } from "../../../../src/ported/components/chat/usePermissionResponse";
import { provide, useHook } from "../../../../src/state/hooks/use-hook";

function PermissionResponseApp() {
  const unavailable = signal(false);
  const handlers = new Set<Parameters<PermissionResponseHost["subscribeShortcut"]>[0]>();
  const host: PermissionResponseHost = {
    actionsUnavailable: unavailable,
    shortcutBindings: () => ({}),
    subscribeShortcut(listener) {
      handlers.add(listener);
      return () => { handlers.delete(listener); };
    },
    async respondToPermission(sessionID, permissionID, response) {
      await Storage.setItem("request", JSON.stringify({ sessionID, permissionID, response }));
    },
  };

  function Card({ column, id }: { column: PermissionColumn; id: string }) {
    const permission: PermissionRequest = { id, sessionID: `${column}-session`, action: "bash", resources: [] };
    const card = useHook(
      () => usePermissionResponse(permission, (response) => { void Storage.setItem("response", response); }),
      [provide(PermissionResponseHostContext, () => host), provide(PermissionResponseColumnContext, () => column)],
    );
    return (
      <>
        <View testID={`answer-${id}`} role="button" onPress={() => void card().respond("once")}><Text>Answer {id}</Text></View>
        <Text testID={`state-${id}`}>{card().hasResponded ? "Answered" : "Pending"}</Text>
      </>
    );
  }

  function dispatch(column: PermissionColumn) {
    const consumed = Array.from(handlers).some((listener) => listener(column, "alt+enter"));
    void Storage.setItem("consumed", String(consumed));
  }

  return (
    <View>
      <Card column="main" id="older" />
      <Card column="main" id="newer" />
      <Card column="pinned" id="pinned" />
      <View testID="toggle-connection" role="button" onPress={() => unavailable.set(!unavailable())}><Text>Toggle connection</Text></View>
      <View testID="shortcut-main" role="button" onPress={() => dispatch("main")}><Text>Main shortcut</Text></View>
      <View testID="shortcut-pinned" role="button" onPress={() => dispatch("pinned")}><Text>Pinned shortcut</Text></View>
    </View>
  );
}

mount(PermissionResponseApp);

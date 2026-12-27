import { signal } from "nsh";
import { Data, type PermissionAsk } from "openchamber-native";

// `sources/native-signals` reads these once when it loads, so this module comes before anything of the app.
export const asks = signal<{ items: PermissionAsk[] }>({ items: [] });
export const formEvents = signal(0);

Object.assign(Data, { sidePermissions: async () => asks, sideForms: async () => formEvents });

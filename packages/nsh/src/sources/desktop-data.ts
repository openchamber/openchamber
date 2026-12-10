import { Data } from "openchamber-native";

export const status = await Data.status();
export const sessions = await Data.sessions();
export const transcript = await Data.transcript();

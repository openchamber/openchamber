import { unimplemented, type PluginListenerHandle } from "./core";

export const PushNotifications = {
  async checkPermissions(): Promise<{ receive: "denied" }> {
    return { receive: "denied" };
  },
  async requestPermissions(): Promise<{ receive: "denied" }> {
    return { receive: "denied" };
  },
  async register(): Promise<void> {
    throw unimplemented("PushNotifications", "register");
  },
  async getDeliveredNotifications(): Promise<{ notifications: [] }> {
    return { notifications: [] };
  },
  async addListener(): Promise<PluginListenerHandle> {
    return { remove: async () => undefined };
  },
};

import { unavailable, type PluginListenerHandle } from "./core";

const NO_PUSH = "it has no push service";

const reject = (method: string) => (): Promise<never> => Promise.reject(unavailable("PushNotifications", method, NO_PUSH));

export const PushNotifications = {
  checkPermissions: reject("checkPermissions"),
  requestPermissions: reject("requestPermissions"),
  register: reject("register"),
  unregister: reject("unregister"),
  getDeliveredNotifications: reject("getDeliveredNotifications"),
  removeDeliveredNotifications: reject("removeDeliveredNotifications"),
  removeAllDeliveredNotifications: reject("removeAllDeliveredNotifications"),
  createChannel: reject("createChannel"),
  deleteChannel: reject("deleteChannel"),
  listChannels: reject("listChannels"),
  async addListener(): Promise<PluginListenerHandle> {
    return { remove: async () => undefined };
  },
  async removeAllListeners(): Promise<void> {},
};

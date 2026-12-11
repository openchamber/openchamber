// The NSH app has no push service (no APNs or FCM registration in NSH 0.9.0 or the ext),
// so nothing here can say what the system's permission is or which notifications it shows.
// Every query rejects with UNAVAILABLE instead of answering "denied" or "none": packages/ui
// then reads the permission as unknown and its enable action as an error, not as a block
// the user set in the system's settings. addListener resolves, since no push event will come.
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

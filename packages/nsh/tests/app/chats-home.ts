import "../../src/host/install";

import { FS_HOME_ROUTE } from "@/lib/filesystemHomeInfo";

export const CHATS = "/home/me/.config/openchamber/chats";

// React's stores read the home folder while they load, so import this module before them.
Object.assign(globalThis, {
  fetch: async (request: RequestInfo | URL) => {
    if (!String(request instanceof Request ? request.url : request).includes(FS_HOME_ROUTE)) throw new Error("offline");
    return Response.json({ home: "/home/me", chatsRoot: CHATS });
  },
});

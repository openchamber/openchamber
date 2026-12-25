import { opencodeClient } from "@/lib/opencode/client";

import { sharedWhileOut } from "../app/chat/shared-reads";

const PAGE_LIMIT = 200;

export const newestSyntheticPage = sharedWhileOut((sessionId, directory) => opencodeClient
  .getScopedSdkClient(directory)
  .message.list({ sessionID: sessionId, type: "synthetic", order: "desc", limit: PAGE_LIMIT }));

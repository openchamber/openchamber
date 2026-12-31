import { createSpaceOpenCode, archivedChatOf, type SpaceOpenCodeOptions, type ArchivedChatInfo } from '@openchamber/web/server/lib/spaces/space-opencode.js';
import { createLoginKeeper, type LoginKeeperOptions } from '@openchamber/web/server/lib/spaces/login-keeper.js';

export async function archive(options: SpaceOpenCodeOptions, keeper: LoginKeeperOptions, space: string, id: string) {
  const client = createSpaceOpenCode(options);
  const chat = await client.exportChat(space, id);
  const info: ArchivedChatInfo = archivedChatOf(chat, { directory: '/test', archivedAt: 1, keepParent: false }).info;
  await createLoginKeeper(keeper).tick();
  return info;
}

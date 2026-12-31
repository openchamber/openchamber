import { expect, test } from 'vitest';
import { UI_BLOCKS_ASKING_GUIDANCE, buildUiBlocksGuidance } from '../../ui/src/components/chat/uiBlocks/guidance';
import * as server from '../server/lib/session-knowledge/ui-blocks-guidance';

test('the server copy matches the catalog (run ui-blocks:generate after a catalog change)', () => {
  expect(server.UI_BLOCKS_GUIDANCE).toBe(buildUiBlocksGuidance());
  expect(server.UI_BLOCKS_ASKING_GUIDANCE).toBe(UI_BLOCKS_ASKING_GUIDANCE);
});

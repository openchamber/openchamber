import { describe, expect, test } from 'bun:test';
import { UI_BLOCKS_ASKING_GUIDANCE, UI_BLOCK_EXAMPLES, buildUiBlocksGuidance } from './guidance';
import { UI_BLOCKS_GUIDANCE_PATH } from './guidanceModule';
import { parseUiBlock } from './catalog';

describe('UI block guidance', () => {
  test('the server copy matches the catalog (run ui-blocks:generate after a catalog change)', async () => {
    const server = await import(UI_BLOCKS_GUIDANCE_PATH);
    expect(server.UI_BLOCKS_GUIDANCE).toBe(buildUiBlocksGuidance());
    expect(server.UI_BLOCKS_ASKING_GUIDANCE).toBe(UI_BLOCKS_ASKING_GUIDANCE);
  });

  test('every example the agent reads is a valid block', () => {
    for (const example of UI_BLOCK_EXAMPLES) {
      expect(buildUiBlocksGuidance()).toContain(example);
      expect(parseUiBlock(example, true).kind).toBe('ready');
    }
  });
});

import { fileURLToPath } from 'node:url';

export const UI_BLOCKS_GUIDANCE_PATH = fileURLToPath(
  new URL('../../../../../web/server/lib/session-knowledge/ui-blocks-guidance.ts', import.meta.url),
);

export function renderUiBlocksGuidanceModule(guidance: string, asking: string): string {
  return [
    `export const UI_BLOCKS_GUIDANCE = ${JSON.stringify(guidance)};`,
    `export const UI_BLOCKS_ASKING_GUIDANCE = ${JSON.stringify(asking)};`,
    '',
  ].join('\n');
}

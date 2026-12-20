import { writeFileSync } from 'node:fs';
import { UI_BLOCKS_ASKING_GUIDANCE, buildUiBlocksGuidance } from './guidance';
import { UI_BLOCKS_GUIDANCE_PATH, renderUiBlocksGuidanceModule } from './guidanceModule';

writeFileSync(UI_BLOCKS_GUIDANCE_PATH, renderUiBlocksGuidanceModule(buildUiBlocksGuidance(), UI_BLOCKS_ASKING_GUIDANCE));

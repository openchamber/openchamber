import { createRequire } from 'node:module';

const luxon: typeof import('luxon') = createRequire(import.meta.url)('luxon');
export const { DateTime, IANAZone } = luxon;

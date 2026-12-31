import { binding } from '../../native.js';
import { parseDiffFiles } from './hunks.js';
import type { buildDigest as Build, DiffSection } from '../../../contracts/lib/walkthrough/digest.js';
export type { DiffSection, DigestFile } from '../../../contracts/lib/walkthrough/digest.js';

const digest = binding<(sections: DiffSection[], parse: typeof parseDiffFiles) => ReturnType<typeof Build>>('walkthrough.digest');
export const buildDigest: typeof Build = sections => digest(sections, parseDiffFiles);

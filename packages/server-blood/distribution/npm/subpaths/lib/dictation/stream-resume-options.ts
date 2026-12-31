import { binding } from '../../native.js';
import type * as API from '../../../contracts/lib/dictation/stream-resume-options.js';
export const resumeOptionsOf = binding<typeof API.resumeOptionsOf>('speech.resume');
export const sameResumeOptions = binding<typeof API.sameResumeOptions>('speech.sameResume');

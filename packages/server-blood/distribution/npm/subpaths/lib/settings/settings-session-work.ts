import { binding } from '../../native.js';

import type * as API from '../../../contracts/lib/settings/settings-session-work.js';

export const sanitizeSessionWorkSettings = binding<typeof API.sanitizeSessionWorkSettings>('other.sessionWork');
export const sessionWorkResponseFields = binding<typeof API.sessionWorkResponseFields>('other.sessionFields');

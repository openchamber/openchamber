import { binding } from '../../native.js';
import type * as Theme from '../../../contracts/lib/terminal/theme-response.js';

export const terminalThemeModeReport = binding<typeof Theme.terminalThemeModeReport>('spaces.mode');
export const consumeTerminalThemeQueries = binding<typeof Theme.consumeTerminalThemeQueries>('spaces.queries');

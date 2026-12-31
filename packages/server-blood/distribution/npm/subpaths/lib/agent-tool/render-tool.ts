import { pluginText } from '../../plugin-text.js';
import { SHARE_TOOL_PARAMETER } from '../share-pages/share-input.js';

export const RENDER_PAGE_UI_DESCRIPTION = pluginText('RENDER_PAGE_UI_DESCRIPTION');
export const RENDER_ACCEPTED_HEADER = 'x-openchamber-render-accepted';
export const REPORT_RENDER_ACCEPTED = pluginText('REPORT_RENDER_ACCEPTED');
export const SHARE_FIELDS = Object.freeze(Object.keys(SHARE_TOOL_PARAMETER.properties));
export const shareFoldBlock = (fields: readonly string[] | null) => pluginText('shareFoldBlock', fields);

import { pluginText } from '../../plugin-text.js';

export const TOOL_SCHEMA_VERSION = 1;
export const ANSWER_FETCH_TIMEOUT = pluginText('ANSWER_FETCH_TIMEOUT');
export const ANSWER_METADATA = pluginText('ANSWER_METADATA');
export const ANSWER_WAIT_RELEASE = pluginText('ANSWER_WAIT_RELEASE');
export const answerClosedInChat = (note: string) => pluginText('answerClosedInChat', note);
export const answerConnectionLost = (note: string) => pluginText('answerConnectionLost', note);
export const answerWaitSetup = (waitsWhen: string) => pluginText('answerWaitSetup', waitsWhen);

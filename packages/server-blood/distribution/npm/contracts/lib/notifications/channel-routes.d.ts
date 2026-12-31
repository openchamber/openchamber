import type { Application } from '../shared/http-contracts.js';
import type { createExtensionNotificationChannels } from './extension-channels.js';
export declare const registerNotificationChannelRoutes: (app: Application, { channels }: {
    channels: Pick<ReturnType<typeof createExtensionNotificationChannels>, 'list' | 'connect' | 'disconnect'>;
}) => void;

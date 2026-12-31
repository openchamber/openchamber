import type { JsonValue } from './contracts.js';
export declare const genericNotificationTitle: (kind: string) => string;
export declare const truncateNotificationText: (text: string | null | undefined, maxLength?: number) => string;
export interface NotificationMessageSettings {
    maxLastMessageLength?: JsonValue;
}
export declare const prepareNotificationLastMessage: ({ message, settings }: {
    message: string | null | undefined;
    settings: NotificationMessageSettings | null | undefined;
}) => Promise<string>;

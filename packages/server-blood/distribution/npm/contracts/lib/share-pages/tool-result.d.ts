import type { ShareGroup } from './store.js';
type ShareRecipient = ShareGroup['recipients'][number];
type ShareResultStatus = Exclude<ShareRecipient['status'], 'open' | 'locked' | 'answered' | 'no-account'> | 'sent' | 'link-ready';
type RecipientToolStatus = {
    label: string;
    status: ShareResultStatus;
} | {
    label: string;
    status: 'no-account';
    email: string;
};
export declare const shareToolSnapshot: ({ expiresAt, recipients }: ShareGroup) => {
    expiresAt: number;
    recipients: RecipientToolStatus[];
};
export declare const renderShareResult: (title: string, { recipients, expiresAt }: ReturnType<typeof shareToolSnapshot>) => {
    title: string;
    shared: {
        recipients: RecipientToolStatus[];
        expiresAt: string;
    };
    note: string;
};
export {};

import { z } from 'zod';

import { readAsBase64 } from '@/lib/nativeFileShare';
import { getClientPlatform } from '@/lib/platform';

export const PICTURE_SAVE_MAX_BYTES = 50 * 1024 * 1024;

const OUTCOMES = ['saved', 'denied', 'denied-permanently', 'storage-full', 'unsupported', 'busy', 'failed'] as const;
export type PictureSaveOutcome = (typeof OUTCOMES)[number];

const outcomeSchema = z.enum(OUTCOMES);
const rejectionSchema = z.object({ code: outcomeSchema });
const replySchema = z.string().transform((text, context) => {
    try {
        return JSON.parse(text);
    } catch {
        context.addIssue({ code: 'custom', message: 'Reply is not JSON' });
        return z.NEVER;
    }
}).pipe(z.object({ id: z.number(), status: outcomeSchema }));

type IosPictureSave = { save: (options: { data: string; name: string }) => Promise<{ status: string }> };

type CapacitorGlobal = {
    isPluginAvailable?: (name: string) => boolean;
    registerPlugin?: (name: string) => IosPictureSave;
};

type AndroidPictureSaveChannel = {
    postMessage: (message: string) => void;
    addEventListener: (type: 'message', listener: (event: MessageEvent) => void) => void;
    removeEventListener: (type: 'message', listener: (event: MessageEvent) => void) => void;
};

// SAFETY: the native shells inject `Capacitor` and, on Android, the `ocPictureSave` listener object
// with these shapes; both are absent in every other runtime, which the optional members account for.
const nativeGlobals = (): { Capacitor?: CapacitorGlobal; ocPictureSave?: AndroidPictureSaveChannel } => (
    window as typeof window & { Capacitor?: CapacitorGlobal; ocPictureSave?: AndroidPictureSaveChannel }
);

let iosPlugin: IosPictureSave | null = null;
let nextRequestId = 1;

export const nativePictureSaveAvailable = (): boolean => {
    const platform = getClientPlatform();
    if (platform === 'ios') return nativeGlobals().Capacitor?.isPluginAvailable?.('PictureSave') === true;
    if (platform === 'android') return Boolean(nativeGlobals().ocPictureSave?.postMessage);
    return false;
};

const saveOnIos = async (data: string, name: string): Promise<PictureSaveOutcome> => {
    const capacitor = nativeGlobals().Capacitor;
    if (!capacitor?.registerPlugin) return 'failed';
    iosPlugin ??= capacitor.registerPlugin('PictureSave');
    try {
        await iosPlugin.save({ data, name });
        return 'saved';
    } catch (error) {
        const rejection = rejectionSchema.safeParse(error);
        return rejection.success ? rejection.data.code : 'failed';
    }
};

const saveOnAndroid = (channel: AndroidPictureSaveChannel, data: string, name: string): Promise<PictureSaveOutcome> => (
    new Promise((resolve) => {
        const id = nextRequestId++;
        const onMessage = (event: MessageEvent) => {
            const parsed = replySchema.safeParse(event.data);
            if (!parsed.success || parsed.data.id !== id) return;
            channel.removeEventListener('message', onMessage);
            resolve(parsed.data.status);
        };
        channel.addEventListener('message', onMessage);
        channel.postMessage(JSON.stringify({ id, name, data }));
    })
);

export const savePictureToDevice = async (bytes: Blob, name: string): Promise<PictureSaveOutcome> => {
    if (bytes.size > PICTURE_SAVE_MAX_BYTES) return 'unsupported';
    const platform = getClientPlatform();
    const data = await readAsBase64(bytes);
    if (platform === 'ios') return saveOnIos(data, name);
    const channel = nativeGlobals().ocPictureSave;
    if (platform === 'android' && channel) return saveOnAndroid(channel, data, name);
    return 'failed';
};

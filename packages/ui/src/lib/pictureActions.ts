import { nativePictureSaveAvailable } from '@/lib/nativePictureSave';
import { getClientPlatform } from '@/lib/platform';

type PictureActionPlan = { download: 'device' | 'link' | null; share: 'native' | 'web' | null };

const EXTENSION_BY_IMAGE_MIME = new Map([['image/png', 'png'], ['image/jpeg', 'jpg'], ['image/gif', 'gif'], ['image/webp', 'webp'], ['image/avif', 'avif'], ['image/svg+xml', 'svg'], ['image/heic', 'heic']]);

const MAX_NAME_LENGTH = 120;

const isUnsafeNameCharacter = (code: number): boolean => (
    code <= 0x1f || (code >= 0x7f && code <= 0x9f) || code === 0x61c || code === 0x200e || code === 0x200f
    || (code >= 0x202a && code <= 0x202e) || (code >= 0x2066 && code <= 0x2069)
);

export const pictureDisplayName = (raw: string | undefined): string | null => {
    const cleaned = Array.from(raw ?? '').filter((character) => !isUnsafeNameCharacter(character.codePointAt(0) ?? 0)).join('').trim();
    if (!cleaned || /^(?:[a-z][a-z0-9+.-]*:\/\/|\/\/|(?:data|blob|javascript|file):)/i.test(cleaned)) return null;
    return cleaned.length > MAX_NAME_LENGTH ? `${cleaned.slice(0, MAX_NAME_LENGTH - 1)}…` : cleaned;
};

export const savedPictureName = (filename: string | undefined, type: string): string => {
    const name = pictureDisplayName(filename?.split(/[\\/]/).pop())?.replace(/…$/, '') || 'image';
    if (/\.[A-Za-z0-9]{2,5}$/.test(name)) return name;
    return `${name}.${EXTENSION_BY_IMAGE_MIME.get(type) ?? 'png'}`;
};

export const isSvgPicture = (name: string, type: string | undefined): boolean => (
    type === 'image/svg+xml' || /\.svg$/i.test(name)
);

const browserSharesFiles = (): boolean => {
    try {
        return navigator.canShare?.({ files: [new File([], 'picture.png', { type: 'image/png' })] }) === true;
    } catch {
        return false;
    }
};

export const pictureActionPlan = ({ handheld, svg }: { handheld: boolean; svg: boolean }): PictureActionPlan => {
    const platform = getClientPlatform();
    if (platform === 'vscode') return { download: null, share: null };
    if (platform === 'ios' || platform === 'android') {
        return { download: !svg && nativePictureSaveAvailable() ? 'device' : null, share: 'native' };
    }
    if (!handheld) return { download: 'link', share: null };
    return { download: 'link', share: browserSharesFiles() ? 'web' : null };
};

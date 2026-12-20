declare const __APP_VERSION__: string | undefined;

export const appVersion = (): string => (typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : 'unknown');

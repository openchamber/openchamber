export type HostedFontFormat = 'woff2' | 'woff' | 'ttf' | 'otf';

export interface HostedFont {
  id: string;
  name: string;
  family: string;
  format: HostedFontFormat;
  size: number;
  uploadedAt: number;
}

export type HostedFontListResult =
  | { status: 'available'; fonts: HostedFont[] }
  | { status: 'unsupported' };

export type HostedFontReadResult =
  | { status: 'ok'; bytes: ArrayBuffer; mime: string }
  | { status: 'not-found' }
  | { status: 'unsupported' };

export interface HostedFontsAPI {
  list(): Promise<HostedFontListResult>;
  upload(file: File, options?: { onProgress?: (loaded: number, total: number) => void }): Promise<HostedFont>;
  read(id: string): Promise<HostedFontReadResult>;
  remove(id: string): Promise<{ removed: boolean }>;
}

declare module './types' {
  interface RuntimeAPIs {
    hostedFonts?: HostedFontsAPI;
  }
}

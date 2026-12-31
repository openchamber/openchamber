import type { Response } from '../shared/http-contracts.js';
export declare const setPreviewHeaders: (res: Response) => void;
export declare const setRawFileHeaders: (res: Response, mimeType: string, fileName: string, download: boolean) => void;

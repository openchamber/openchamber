import type { LocalModelCatalog } from './model-catalog.js';
export declare const kokoroSpeakers: string[];
export declare function kokoroLanguage(speaker: number): string;
export declare const qwenLanguages: Map<string, string>;
export declare function speechModels(backend: 'mlx' | 'onnx'): LocalModelCatalog;

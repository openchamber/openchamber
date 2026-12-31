import type { QueryValue as HttpQueryValue } from '../shared/http-contracts.js';
type QueryValue = HttpQueryValue | null | undefined;
export declare const parseGuestUrlToken: (value: QueryValue) => string;
export declare const listRelativeGuestScriptHrefs: (html: string) => string[];
export declare const resolveGuestHtmlRelativePath: (entry: string, href: string) => string | null;
export declare const listRelativeGuestAssetHrefs: (html: string) => string[];
export declare const injectGuestAssetTokens: (html: string, token: string) => string;
export {};

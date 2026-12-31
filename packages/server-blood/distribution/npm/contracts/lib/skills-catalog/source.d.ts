import type { JsonValue } from '../shared/json-values.js';
interface SourceOptions {
    subpath?: JsonValue | undefined;
}
interface ParsedSourceBase {
    ok: true;
    host: string | null | undefined;
    cloneUrlSsh: string;
    cloneUrlHttps: string;
    effectiveSubpath: string | null;
    normalizedRepo: string;
}
interface InvalidSource {
    ok: false;
    error: {
        kind: 'invalidSource';
        message: string;
    };
}
export declare function parseSkillRepoSource(input?: JsonValue, options?: SourceOptions): (ParsedSourceBase & {
    ref: string | null;
}) | InvalidSource;
export {};

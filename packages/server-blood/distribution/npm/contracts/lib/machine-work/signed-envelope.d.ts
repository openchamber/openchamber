import type { RelayIdentity } from '../relay/identity.js';
import type { JsonValue } from '../shared/json-values.js';
export declare const digestEnvelopeBody: (body: JsonValue) => string;
export declare function signEnvelope(identity: RelayIdentity, domain: string, to: string, context: string, body: JsonValue): {
    body: JsonValue;
    key: {
        kty: "EC";
        crv: "P-256";
        x: string;
        y: string;
    };
    signature: string;
};
export declare function openEnvelope(wire: JsonValue, domain: string, from: string, to: string, context: string): JsonValue | null;

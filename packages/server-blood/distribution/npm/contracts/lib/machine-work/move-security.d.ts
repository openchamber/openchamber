import { z } from 'zod';
import type { RelayIdentity } from '../relay/identity.js';
import type { JsonValue } from '../shared/json-values.js';
import { digestEnvelopeBody } from './signed-envelope.js';
export declare const MOVE_TRANSCRIPT_BYTES: number;
export declare const MOVE_WIRE_BYTES: number;
export declare const moveDigestSchema: z.ZodString;
export declare const sealedMoveSchema: z.ZodObject<{
    sealed: z.ZodString;
}, z.core.$strip>;
export declare const digestMoveData: typeof digestEnvelopeBody;
export declare const movePurpose: (action: 'capture' | 'prepare' | 'stage', operation: string) => string;
export declare const signMoveEnvelope: (identity: RelayIdentity, to: string, context: string, body: JsonValue) => {
    body: JsonValue;
    key: {
        kty: "EC";
        crv: "P-256";
        x: string;
        y: string;
    };
    signature: string;
};
export declare function verifyMoveEnvelope(wire: JsonValue, from: string, to: string, context: string): JsonValue;
export declare const moveReceiptSchema: z.ZodObject<{
    operation: z.ZodUUID;
    sessionId: z.ZodString;
    digest: z.ZodString;
}, z.core.$strip>;

import { z } from 'zod';

import { fromBase64Url, fromUtf8, utf8 } from './bytes.ts';
import { fail } from './errors.ts';

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

export const jsonValueSchema: z.ZodType<JsonValue> = z.lazy(() => z.union([
  z.string(), z.number(), z.boolean(), z.null(), z.array(jsonValueSchema), z.record(z.string(), jsonValueSchema),
]));

export const jsonObjectSchema = z.record(z.string(), jsonValueSchema);
export type JsonObject = z.infer<typeof jsonObjectSchema>;

export const uint32Schema = z.number().int().min(0).max(0xffffffff);
export const positiveUint32Schema = z.number().int().min(1).max(0xffffffff);
export const timestampSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
export const sequenceSchema = z.number().int().min(1).max(Number.MAX_SAFE_INTEGER);

export const base64UrlBytesSchema = (length: number) => z.string().refine((value) => {
  try {
    return fromBase64Url(value).length === length;
  } catch {
    return false;
  }
}, `Expected base64url of ${length} bytes`);

export const parseJsonText = (text: string): JsonValue => {
  try {
    return jsonValueSchema.parse(JSON.parse(text));
  } catch (error) {
    return fail('unsupported-format', 'Not JSON', error instanceof Error ? error : undefined);
  }
};

export const parseCanonicalJson = <Schema extends z.ZodType>(bytes: Uint8Array, schema: Schema): z.output<Schema> => {
  const text = fromUtf8(bytes);
  const result = schema.safeParse(parseJsonText(text));
  if (!result.success) return fail('unsupported-format', `Unexpected document: ${result.error.issues[0]?.message ?? 'invalid'}`);
  if (JSON.stringify(result.data) !== text) return fail('unsupported-format', 'Document is not in canonical form');
  return result.data;
};

export const encodeCanonicalJson = <Schema extends z.ZodType>(schema: Schema, value: z.input<Schema>): Uint8Array => {
  const result = schema.safeParse(value);
  if (!result.success) return fail('invalid-input', `Invalid document: ${result.error.issues[0]?.message ?? 'invalid'}`);
  return utf8(JSON.stringify(result.data));
};

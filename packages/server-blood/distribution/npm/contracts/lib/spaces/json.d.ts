export type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject;
export interface JsonObject {
    [key: string]: JsonValue;
}
export declare const parseJson: (text: string) => JsonValue;
export declare const isJsonObject: (value: JsonValue) => value is JsonObject;

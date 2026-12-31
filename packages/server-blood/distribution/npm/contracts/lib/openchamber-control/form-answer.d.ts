export interface FormField {
    key: string;
    type: string;
    default?: unknown;
    when?: readonly FormClause[];
}
interface FormClause {
    key: string;
    op: 'eq' | 'neq';
    value: unknown;
}
export interface FormValues {
    [key: string]: FormField['default'];
}
export declare const completeFormAnswer: (fields: readonly FormField[], values: FormValues) => FormValues;
export {};

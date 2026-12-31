export type ByteRange = {
    kind: 'range';
    start: number;
    end: number;
} | {
    kind: 'whole';
} | {
    kind: 'unsatisfiable';
};
export declare const resolveByteRange: (header: string | string[] | undefined, size: number) => ByteRange;

export declare const SERVICE_EVENT_CHARS_PER_SECOND = 256000;
export declare const createEventRate: (max: {
    events: number;
    chars: number;
}, now: () => number) => (key: string, chars: number) => boolean;

type Listener = (hint?: {
    origin: 'user';
}) => void;
export declare const subscribeFilePublication: (file: string, listener: Listener) => () => void;
export declare const publishFileChange: (file: string, user?: boolean) => void;
export {};

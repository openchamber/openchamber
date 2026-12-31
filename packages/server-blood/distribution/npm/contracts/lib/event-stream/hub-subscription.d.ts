export interface HubSubscriptionTarget<Payload> {
    subscribeEvent: (listener: (event: {
        translated?: () => Payload[];
    } | null | undefined) => void) => () => void;
    subscribeStatus: (listener: (status: {
        type: string;
    } | null | undefined) => void) => () => void;
    isConnected?: () => boolean;
}
export declare const createHubSubscription: () => {
    attach: <Payload>(hub: HubSubscriptionTarget<Payload> | null | undefined, { onPayload, onConnect }: {
        onPayload: (payload: Payload) => void;
        onConnect: () => void;
    }) => () => void;
    stop: () => void;
    isConnected: () => boolean;
};

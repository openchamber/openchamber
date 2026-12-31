export declare const REQUIRED_PLACE_METHODS: readonly ['check', 'create', 'list', 'exec', 'execArgv', 'connect', 'stop', 'start', 'remove', 'verify'];
type PlaceRegistration = {
    id: string;
} & Record<typeof REQUIRED_PLACE_METHODS[number], (...args: never[]) => void>;
export declare function createPlaceRegistry<Place extends PlaceRegistration>(initialPlaces?: Place[]): {
    register: (place: Place) => Place;
    get: (placeId: string | null | undefined) => Place | null;
    list: () => Place[];
    seal: () => void;
};
export {};

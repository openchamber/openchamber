import React from 'react';

import { AssetTooLargeError } from '@/lib/runtime-asset';
import { subscribeRuntimeEndpointWillChange } from '@/lib/runtime-switch';

type Loadable = { protected?: boolean; load?: (signal?: AbortSignal) => Promise<Blob> };

type Loads = {
    items: readonly Loadable[] | null;
    blobs: ReadonlyMap<number, Blob>;
    failed: ReadonlySet<number>;
    tooLarge: ReadonlySet<number>;
};

export type GalleryImageLoads = {
    blobOf: (index: number) => Blob | undefined;
    failed: (index: number) => boolean;
    tooLarge: (index: number) => boolean;
    request: (index: number) => void;
    retry: (index: number) => void;
};

const EMPTY: Loads = { items: null, blobs: new Map(), failed: new Set(), tooLarge: new Set() };

export function useGalleryImageLoads(items: readonly Loadable[] | null, current: number, open: boolean, neighbours: boolean): GalleryImageLoads {
    const [stored, setStored] = React.useState<Loads>(EMPTY);
    const loads = stored.items === items ? stored : { ...EMPTY, items };
    if (stored.items !== items) setStored(loads);
    const inFlightRef = React.useRef(new Map<number, AbortController>());
    const itemsRef = React.useRef(items);
    itemsRef.current = items;
    const loadsRef = React.useRef(loads);
    loadsRef.current = loads;

    const abortAll = React.useCallback(() => {
        for (const controller of inFlightRef.current.values()) controller.abort();
        inFlightRef.current.clear();
    }, []);

    const request = React.useCallback((index: number) => {
        const owner = itemsRef.current;
        const item = owner?.[index];
        const state = loadsRef.current;
        if (!item?.protected || !item.load || state.blobs.has(index) || state.failed.has(index) || state.tooLarge.has(index) || inFlightRef.current.has(index)) return;
        const controller = new AbortController();
        inFlightRef.current.set(index, controller);
        item.load(controller.signal).then((blob) => {
            if (controller.signal.aborted) return;
            setStored((previous) => {
                if (previous.items !== owner) return previous;
                const blobs = new Map(previous.blobs);
                blobs.set(index, blob);
                return { ...previous, blobs };
            });
        }, (error) => {
            if (controller.signal.aborted) return;
            setStored((previous) => {
                if (previous.items !== owner) return previous;
                if (error instanceof AssetTooLargeError) return { ...previous, tooLarge: new Set(previous.tooLarge).add(index) };
                const failed = new Set(previous.failed);
                failed.add(index);
                return { ...previous, failed };
            });
        }).finally(() => {
            if (inFlightRef.current.get(index) === controller) inFlightRef.current.delete(index);
        });
    }, []);

    const retry = React.useCallback((index: number) => {
        inFlightRef.current.get(index)?.abort();
        inFlightRef.current.delete(index);
        setStored((previous) => {
            const failed = new Set(previous.failed);
            failed.delete(index);
            const blobs = new Map(previous.blobs);
            blobs.delete(index);
            return { ...previous, failed, blobs };
        });
        const remainingBlobs = new Map(loadsRef.current.blobs);
        remainingBlobs.delete(index);
        loadsRef.current = { ...loadsRef.current, blobs: remainingBlobs, failed: new Set([...loadsRef.current.failed].filter((entry) => entry !== index)) };
        request(index);
    }, [request]);

    React.useEffect(() => {
        if (!open || !items) return;
        request(current);
        if (!neighbours) return;
        request(current + 1);
        request(current - 1);
    }, [current, items, neighbours, open, request]);

    React.useEffect(() => {
        if (!open) abortAll();
    }, [abortAll, open]);

    React.useEffect(() => abortAll, [abortAll, items]);

    React.useEffect(() => subscribeRuntimeEndpointWillChange(() => {
        abortAll();
        setStored((previous) => ({ ...previous, blobs: new Map(), failed: new Set(), tooLarge: new Set() }));
    }), [abortAll]);

    return React.useMemo(() => ({
        blobOf: (index: number) => loads.blobs.get(index),
        failed: (index: number) => loads.failed.has(index),
        tooLarge: (index: number) => loads.tooLarge.has(index),
        request,
        retry,
    }), [loads, request, retry]);
}

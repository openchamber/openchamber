import React from 'react';

export function usePublishNativeValue<T>(value: T, publish: (value: T) => void): void {
    React.useLayoutEffect(() => { publish(value); }, [publish, value]);
}

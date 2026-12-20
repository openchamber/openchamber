import React from 'react';

type Size = { width: number; height: number };

export type AreaChange = { from: Size; to: Size; rotated: boolean };

const orientationType = (): string => window.screen.orientation?.type ?? '';

export function useMeasuredArea<T extends HTMLElement>(onChange: (change: AreaChange) => void): [React.RefCallback<T>, Size | null] {
    const [size, setSize] = React.useState<Size | null>(null);
    const onChangeRef = React.useRef(onChange);
    onChangeRef.current = onChange;
    const ref = React.useCallback((element: T | null) => {
        if (!element) return undefined;
        let last: Size | null = null;
        let orientation = orientationType();
        const measure = () => {
            const { width, height } = element.getBoundingClientRect();
            if (last && last.width === width && last.height === height) return;
            const nextOrientation = orientationType();
            if (last) onChangeRef.current({ from: last, to: { width, height }, rotated: nextOrientation !== orientation });
            orientation = nextOrientation;
            last = { width, height };
            setSize(last);
        };
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(element);
        return () => observer.disconnect();
    }, []);
    return [ref, size];
}

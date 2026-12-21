import React from 'react';

export function useWindowBlur(active: boolean, onBlur: () => void): void {
    const handler = React.useRef(onBlur);
    React.useLayoutEffect(() => { handler.current = onBlur; }, [onBlur]);
    React.useEffect(() => {
        if (!active) return;
        const blur = () => handler.current();
        window.addEventListener('blur', blur);
        return () => {
            blur();
            window.removeEventListener('blur', blur);
        };
    }, [active]);
}

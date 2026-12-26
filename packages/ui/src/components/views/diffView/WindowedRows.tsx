import React from 'react';
import { useLatestRef } from '@/hooks/useLatestRef';
import { runNextTask } from '@/lib/timing/runNextTask';
import { RowWindowContext, type ObserveRow, type RowWindow } from './useWindowedRow';

const ROWS_PER_STEP = 25;

const stepsNear = (near: ReadonlySet<string>, indexOf: ReadonlyMap<string, number>): Set<number> => {
    const steps = new Set<number>();
    for (const key of near) {
        const index = indexOf.get(key);
        if (index === undefined) continue;
        const step = Math.floor(index / ROWS_PER_STEP);
        steps.add(step - 1).add(step).add(step + 1);
    }
    return steps;
};

const sameSteps = (a: ReadonlySet<number>, b: ReadonlySet<number>): boolean => a.size === b.size && [...a].every((step) => b.has(step));

interface WindowedRowsProps {
    rowKeys: readonly string[];
    keptKeys: ReadonlySet<string>;
    initialRows: number;
    observeRow: ObserveRow;
    gapClassName: string;
    children: (index: number) => React.ReactNode;
}

export function WindowedRows({ rowKeys, keptKeys, initialRows, observeRow, gapClassName, children }: WindowedRowsProps) {
    const indexOf = React.useMemo(() => new Map(rowKeys.map((key, index) => [key, index])), [rowKeys]);
    const near = React.useRef<Set<string> | null>(null);
    near.current ??= new Set(rowKeys.slice(0, initialRows));
    const [shownNear, setShownNear] = React.useState<ReadonlySet<string>>(() => new Set(rowKeys.slice(0, initialRows)));
    const [filled, setFilled] = React.useState<ReadonlySet<string>>(() => new Set());
    const [held, setHeld] = React.useState<ReadonlySet<string>>(() => new Set());
    const holding = React.useRef(new Set<string>());
    const indexRef = useLatestRef(indexOf);
    const keysRef = useLatestRef(rowKeys);

    const rowWindow = React.useMemo<RowWindow & { showGap: (from: number, to: number) => void; fillGap: (from: number) => void }>(() => {
        const publish = () => setShownNear((previous) => {
            const next = near.current ?? new Set<string>();
            return sameSteps(stepsNear(previous, indexRef.current), stepsNear(next, indexRef.current)) ? previous : new Set(next);
        });
        const publishHeld = () => {
            const next = new Set(holding.current);
            setHeld((previous) => (previous.size === next.size && [...next].every((key) => previous.has(key)) ? previous : next));
        };
        const setNear = (key: string, isNear: boolean) => {
            if (isNear) near.current?.add(key);
            else near.current?.delete(key);
            publish();
            setFilled((previous) => {
                if (!previous.has(key)) return previous;
                const next = new Set(previous);
                next.delete(key);
                return next;
            });
        };
        return {
            observe: (key, node, update) => observeRow(node, (isNear) => {
                update(isNear);
                setNear(key, isNear);
            }),
            hold: (key, isHeld) => {
                if (isHeld) {
                    holding.current.add(key);
                    publishHeld();
                    return;
                }
                holding.current.delete(key);
                runNextTask(publishHeld);
            },
            showGap: (from, to) => {
                for (const key of keysRef.current.slice(from, to)) near.current?.add(key);
                publish();
            },
            fillGap: (from) => setFilled((previous) => new Set(previous).add(keysRef.current[from])),
        };
    }, [indexRef, keysRef, observeRow]);

    const steps = React.useMemo(() => {
        const shown = stepsNear(shownNear, indexOf);
        for (const key of filled) {
            const index = indexOf.get(key);
            if (index !== undefined) shown.add(Math.floor(index / ROWS_PER_STEP));
        }
        return shown;
    }, [filled, indexOf, shownNear]);
    const kept = React.useMemo(() => {
        const indexes = new Set<number>();
        for (const key of keptKeys) {
            const index = indexOf.get(key);
            if (index !== undefined) indexes.add(index);
        }
        for (const key of held) {
            const index = indexOf.get(key);
            if (index === undefined) continue;
            for (const near of [index - 1, index, index + 1]) if (near >= 0 && near < indexOf.size) indexes.add(near);
        }
        return [...indexes].sort((a, b) => a - b);
    }, [held, indexOf, keptKeys]);

    const rows: React.ReactNode[] = [];
    const addRow = (index: number) => rows.push(<React.Fragment key={`row:${rowKeys[index]}`}>{children(index)}</React.Fragment>);
    const addGap = (from: number, to: number) => {
        if (from < to) rows.push(<RowGap key={`gap:${rowKeys[from]}`} from={from} to={to} className={gapClassName} observeRow={observeRow} onNear={rowWindow.showGap} onFill={rowWindow.fillGap} />);
    };
    let nextKept = 0;
    for (let start = 0; start < rowKeys.length; start += ROWS_PER_STEP) {
        const end = Math.min(start + ROWS_PER_STEP, rowKeys.length);
        if (steps.has(start / ROWS_PER_STEP)) {
            for (let index = start; index < end; index += 1) addRow(index);
            while (nextKept < kept.length && kept[nextKept] < end) nextKept += 1;
            continue;
        }
        let from = start;
        while (nextKept < kept.length && kept[nextKept] < end) {
            addGap(from, kept[nextKept]);
            addRow(kept[nextKept]);
            from = kept[nextKept] + 1;
            nextKept += 1;
        }
        addGap(from, end);
    }
    return <RowWindowContext.Provider value={rowWindow}>{rows}</RowWindowContext.Provider>;
}

const RowGap = React.memo(function RowGap({ from, to, className, observeRow, onNear, onFill }: {
    from: number;
    to: number;
    className: string;
    observeRow: ObserveRow;
    onNear: (from: number, to: number) => void;
    onFill: (from: number) => void;
}) {
    const setGap = React.useCallback((node: HTMLDivElement | null) => {
        if (!node) return undefined;
        return observeRow(node, (isNear) => { if (isNear) onNear(from, to); }, () => onFill(from));
    }, [from, observeRow, onFill, onNear, to]);
    return <div ref={setGap} aria-hidden="true" data-row-gap={to - from} className={className} style={{ height: `calc(var(--windowed-row) * ${to - from})` }} />;
});

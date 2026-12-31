import type { ChangeDesc } from '@codemirror/state';

type Citation = {
    from: number;
    to: number;
    before: number;
    after: number;
    trailingSpace: boolean;
};

export class PendingImageCitations {
    private readonly ranges = new Map<string, Citation>();

    track(names: string[], start: number, leadingSpace: boolean, trailingSpace: boolean) {
        let from = start;
        for (const [index, name] of names.entries()) {
            const to = from + name.length + 2;
            const before = index > 0 || leadingSpace ? from - 1 : from;
            const last = index === names.length - 1;
            const after = !last || trailingSpace ? to + 1 : to;
            this.ranges.set(name, { from, to, before, after, trailingSpace: last && trailingSpace });
            from = to + 1;
        }
    }

    applyChange(changes: ChangeDesc) {
        for (const [name, range] of this.ranges) {
            let edited = false;
            changes.iterChangedRanges((from, to) => {
                if (from < range.to && to > range.from) edited = true;
            });
            if (edited) {
                this.ranges.delete(name);
                continue;
            }
            range.from = changes.mapPos(range.from, 1);
            range.to = changes.mapPos(range.to, -1);
            range.before = changes.mapPos(range.before, 1);
            range.after = changes.mapPos(range.after, -1);
        }
    }

    settle(name: string, text: string) {
        const range = this.ranges.get(name);
        this.ranges.delete(name);
        if (!range || text.slice(range.from, range.to) !== `[${name}]`) return;
        const from = text.slice(range.before, range.from) === ' ' ? range.before : range.from;
        const removeAfter = (range.trailingSpace || from === range.from) && text.slice(range.to, range.after) === ' ';
        const to = removeAfter ? range.after : range.to;
        return { from, to };
    }
}

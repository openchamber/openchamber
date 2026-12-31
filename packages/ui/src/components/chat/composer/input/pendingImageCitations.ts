import type { ChangeDesc } from '@codemirror/state';

type Citation = {
    from: number;
    to: number;
    before: number;
    after: number;
    trailingSpace: boolean;
};

type PendingImageCitationChange = {
    changes: ChangeDesc;
    value: string;
    fromValueProp: boolean;
};

export class PendingImageCitations {
    private readonly ranges = new Map<string, Citation>();
    private text: string | null = null;

    track(names: string[], start: number, leadingSpace: boolean, trailingSpace: boolean, text: string) {
        this.text = text;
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

    clear() {
        this.ranges.clear();
        this.text = null;
    }

    applyChange({ changes, value, fromValueProp }: PendingImageCitationChange) {
        if (fromValueProp) {
            if (this.text === null) this.ranges.clear();
            else this.relocate(this.text, value);
            this.text = value;
            return;
        }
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
        this.text = value;
    }

    take(name: string, text: string) {
        const range = this.ranges.get(name);
        if (!range) return;
        this.ranges.delete(name);
        if (text.slice(range.from, range.to) !== `[${name}]`) return;
        return { from: range.from, to: range.to };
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

    private relocate(previous: string, next: string) {
        let prefix = 0;
        while (prefix < previous.length && prefix < next.length && previous[prefix] === next[prefix]) prefix += 1;
        let suffix = 0;
        while (
            suffix < previous.length - prefix
            && suffix < next.length - prefix
            && previous[previous.length - 1 - suffix] === next[next.length - 1 - suffix]
        ) suffix += 1;
        const oldChangeEnd = previous.length - suffix;
        const newChangeEnd = next.length - suffix;
        const shift = newChangeEnd - oldChangeEnd;
        const mapBoundary = (position: number, assoc: -1 | 1) => {
            if (position < prefix) return position;
            if (position > oldChangeEnd) return position + shift;
            if (prefix === oldChangeEnd) return assoc < 0 ? prefix : newChangeEnd;
            if (position === oldChangeEnd) return newChangeEnd;
            return assoc < 0 ? prefix : newChangeEnd;
        };

        for (const [name, range] of this.ranges) {
            if (range.from < oldChangeEnd && range.to > prefix) {
                this.ranges.delete(name);
                continue;
            }
            const from = mapBoundary(range.from, 1);
            const to = mapBoundary(range.to, -1);
            if (next.slice(from, to) !== `[${name}]`) {
                this.ranges.delete(name);
                continue;
            }
            range.from = from;
            range.to = to;
            range.before = mapBoundary(range.before, 1);
            range.after = mapBoundary(range.after, -1);
        }
    }
}

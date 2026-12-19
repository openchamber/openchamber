export type QuoteCapsuleBox = { left: number; top: number; right: number; bottom: number };

type Span = { left: number; right: number };

export type QuoteCapsuleAnchor = {
    id: string;
    number: number;
    line: QuoteCapsuleBox;
    rtl: boolean;
    text: Span;
    column: Span;
    limits: { top: number; bottom: number };
};

export type QuoteCapsulePlacement = { id: string; number: number; width: number; left: number; top: number };

export function createQuoteCapsulePlacer() {
    const HEIGHT = 18;
    const GAP = 4;
    const SAME_START = 1;
    const REACH = 320;
    const STEP = 2;
    const EPSILON = 0.01;
    const NOT_TEXT = 'script,style,noscript,template,[data-chat-quote-overlay]';

    const widthOf = (number: number): number => HEIGHT + (String(number).length - 1) * 6;

    const clamp = (value: number, min: number, max: number): number => Math.max(min, Math.min(value, max));

    const overlap = (a: QuoteCapsuleBox, b: QuoteCapsuleBox): number => {
        const width = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const height = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        return width > EPSILON && height > EPSILON ? width * height : 0;
    };

    const reachOf = ({ line, limits }: QuoteCapsuleAnchor) => ({
        top: Math.max(line.top - REACH, limits.top),
        bottom: Math.min(line.bottom + REACH, limits.bottom),
    });

    const isWithinReach = (box: QuoteCapsuleBox, anchors: readonly QuoteCapsuleAnchor[]): boolean => anchors.some((anchor) => {
        const reach = reachOf(anchor);
        return box.bottom > reach.top && box.top < reach.bottom;
    });

    const lineOf = (range: Range): { line: QuoteCapsuleBox; rtl: boolean } | null => {
        const { startContainer } = range;
        // SAFETY: nodeType 1 is ELEMENT_NODE.
        const element = startContainer.nodeType === 1 ? startContainer as Element : startContainer.parentElement;
        for (const { left, top, right, bottom } of range.getClientRects()) {
            if (right <= left || bottom <= top) continue;
            const view = range.startContainer.ownerDocument?.defaultView;
            const rtl = Boolean(element && view?.getComputedStyle(element).direction === 'rtl');
            return { line: { left, top, right, bottom }, rtl };
        }
        return null;
    };

    const markerBoxes = (item: Element, { left, top, right, bottom }: QuoteCapsuleBox): QuoteCapsuleBox[] => {
        const list = item.parentElement?.getBoundingClientRect();
        if (!list) return [];
        const firstLineBottom = Math.min(bottom, top + HEIGHT);
        return [
            { left: list.left, top, right: left, bottom: firstLineBottom },
            { left: right, top, right: list.right, bottom: firstLineBottom },
        ].filter((box) => box.right > box.left);
    };

    const textWithinReach = (root: Element, anchors: readonly QuoteCapsuleAnchor[]): QuoteCapsuleBox[] => {
        const found: QuoteCapsuleBox[] = [];
        const range = root.ownerDocument.createRange();
        const visit = (parent: Node) => {
            for (let child = parent.firstChild; child; child = child.nextSibling) {
                if (child.nodeType === 3) {
                    if (!child.textContent?.trim()) continue;
                    range.selectNodeContents(child);
                    for (const rect of range.getClientRects()) {
                        if (rect.width > 0 && rect.height > 0 && isWithinReach(rect, anchors)) found.push(rect);
                    }
                    continue;
                }
                if (child.nodeType !== 1) continue;
                // SAFETY: nodeType 1 is ELEMENT_NODE.
                const element = child as Element;
                if (element.matches(NOT_TEXT)) continue;
                const box = element.getBoundingClientRect();
                if (box.width > 0 && box.height > 0 && !isWithinReach(box, anchors)) continue;
                if (element.matches('li')) found.push(...markerBoxes(element, box));
                visit(element);
            }
        };
        visit(root);
        return found;
    };

    const freeLeft = (taken: readonly QuoteCapsuleBox[], top: number, span: Span, width: number, wanted: number): number | null => {
        const onRow = taken
            .filter((box) => box.bottom > top + EPSILON && box.top < top + HEIGHT - EPSILON)
            .sort((a, b) => a.left - b.left);
        let best: number | null = null;
        let gapStart = span.left;
        for (const { left, right } of [...onRow, { left: span.right, right: span.right }]) {
            const gapEnd = Math.min(left, span.right);
            if (gapEnd - gapStart >= width - EPSILON) {
                const fit = clamp(wanted, gapStart, gapEnd - width);
                if (best === null || Math.abs(fit - wanted) < Math.abs(best - wanted)) best = fit;
            }
            gapStart = Math.max(gapStart, right);
        }
        return best;
    };

    const placeGroup = (anchor: QuoteCapsuleAnchor, width: number, taken: readonly QuoteCapsuleBox[]) => {
        const { line, rtl, text, column } = anchor;
        const limits = reachOf(anchor);
        const boxAt = ({ left, top }: { left: number; top: number }) => ({ left, top, right: left + width, bottom: top + HEIGHT });
        const within = (left: number, span: Span) => clamp(left, span.left, Math.max(span.left, span.right - width));
        const fits = (top: number) => top >= limits.top - EPSILON && top + HEIGHT <= limits.bottom + EPSILON;

        const atStart = within(rtl ? line.right - width : line.left, text);
        const beside = line.top + Math.max(0, (line.bottom - line.top - HEIGHT) / 2);
        const leftOfLine = line.left - GAP - width;
        const rightOfLine = line.right + GAP;
        const columnLeft = column.left;
        const columnRight = within(column.right - width, column);
        const slots = [
            { left: atStart, top: line.top - HEIGHT - GAP },
            { left: within(rtl ? rightOfLine : leftOfLine, text), top: beside },
            { left: within(rtl ? leftOfLine : rightOfLine, text), top: beside },
            { left: rtl ? columnRight : columnLeft, top: beside },
            { left: atStart, top: line.bottom + GAP },
            { left: rtl ? columnLeft : columnRight, top: beside },
        ];
        for (const slot of slots) {
            if (fits(slot.top) && taken.every((box) => overlap(boxAt(slot), box) === 0)) return slot;
        }

        for (let distance = 0; distance <= REACH; distance += STEP) {
            for (const top of [beside - distance, beside + distance]) {
                if (!fits(top)) continue;
                for (const span of [text, column]) {
                    const left = freeLeft(taken, top, span, width, atStart);
                    if (left !== null) return { left, top };
                }
            }
        }

        const covered = slots.map((slot) => {
            const placed = { left: slot.left, top: clamp(slot.top, limits.top, limits.bottom - HEIGHT) };
            return { placed, area: taken.reduce((sum, box) => sum + overlap(boxAt(placed), box), 0) };
        });
        return covered.reduce((best, slot) => (slot.area < best.area ? slot : best)).placed;
    };

    const place = (root: Element, anchors: readonly QuoteCapsuleAnchor[]): QuoteCapsulePlacement[] => {
        if (anchors.length === 0) return [];
        const startOf = ({ line, rtl }: QuoteCapsuleAnchor) => (rtl ? line.right : line.left);
        const groups: QuoteCapsuleAnchor[][] = [];
        for (const anchor of anchors) {
            const group = groups.find(([first]) => first.rtl === anchor.rtl
                && Math.abs(startOf(first) - startOf(anchor)) <= SAME_START
                && Math.abs(first.line.top - anchor.line.top) <= SAME_START);
            if (group) group.push(anchor);
            else groups.push([anchor]);
        }

        const taken = textWithinReach(root, anchors);
        const placements: QuoteCapsulePlacement[] = [];
        for (const group of groups) {
            const [first] = group;
            const width = group.reduce((sum, { number }) => sum + widthOf(number) + GAP, -GAP);
            const { left, top } = placeGroup(first, width, taken);
            taken.push({ left, top, right: left + width, bottom: top + HEIGHT });
            let next = left;
            for (const { id, number } of first.rtl ? [...group].reverse() : group) {
                placements.push({ id, number, width: widthOf(number), left: next, top });
                next += widthOf(number) + GAP;
            }
        }
        return placements;
    };

    return { HEIGHT, GAP, widthOf, lineOf, isWithinReach, place };
}

export const quoteCapsulePlacer = createQuoteCapsulePlacer();

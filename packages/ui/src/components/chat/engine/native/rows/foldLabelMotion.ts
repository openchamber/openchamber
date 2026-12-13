import { prefersReducedMotion } from '@/lib/layoutAnimation';
import { onEachFrame } from '@/lib/timing/onEachFrame';
import { diffFoldLabel, sharedStart, type ClauseChange, type ClauseExit, type CountChange, type FoldClause, type FoldCount } from './foldLabel';

export type FoldClauseDom = {
    readonly clause: FoldClause;
    readonly lead: Text | null;
    readonly body: Node;
    readonly counts: readonly Text[];
};

export type FoldLabelDom = { readonly nodes: readonly Node[]; readonly clauses: readonly FoldClauseDom[] };

const OMEGA = (2 * Math.PI) / 0.3;
const FEATHER = 16;
const REVEAL_FADE_MS = 120;
const WIDTH_WRITE_STEP_PX = 0.1;
const OUT_MS = 90;
const IN_DELAY_MS = 60;
const IN_MS = 90;
const STRIP = Array.from({ length: 21 }, (_, index) => String(index % 10)).join('\n');
const DIGIT_MASK = 'linear-gradient(to bottom, transparent, #000 20%, #000 80%, transparent)';

class Spring {
    constructor(public value: number, public target: number, public velocity = 0) {}

    step(dt: number): void {
        const offset = this.value - this.target;
        const decay = Math.exp(-OMEGA * dt);
        const drive = this.velocity + OMEGA * offset;
        this.value = this.target + (offset + drive * dt) * decay;
        this.velocity = (this.velocity - OMEGA * drive * dt) * decay;
    }

    settled(epsilon: number): boolean {
        return Math.abs(this.value - this.target) < epsilon && Math.abs(this.velocity) < epsilon * 10;
    }
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const fadeOut = (elapsed: number): number => 1 - clamp01(elapsed / OUT_MS);
const fadeIn = (elapsed: number): number => clamp01((elapsed - IN_DELAY_MS) / IN_MS);
const FADE_END_MS = IN_DELAY_MS + IN_MS;

const span = (style: string, ...children: Node[]): HTMLSpanElement => {
    const node = document.createElement('span');
    node.setAttribute('style', style);
    node.append(...children);
    return node;
};

const ghostOf = (style: string, nodes: readonly Node[]): HTMLSpanElement => {
    const ghost = span(style, ...nodes.map((node) => node.cloneNode(true)));
    ghost.setAttribute('aria-hidden', 'true');
    return ghost;
};

const setMask = (node: HTMLElement, value: string): void => {
    node.style.setProperty('mask-image', value);
    node.style.setProperty('-webkit-mask-image', value);
};

const unwrap = (wrapper: HTMLElement, content: HTMLElement): void => {
    while (content.firstChild) wrapper.parentNode?.insertBefore(content.firstChild, wrapper);
    wrapper.remove();
};

const INLINE_BOX = 'display:inline-block;vertical-align:top;white-space:pre;overflow:clip';
const GHOST_INLINE = 'position:absolute;top:0;inset-inline-start:0;white-space:pre;width:max-content;pointer-events:none';
const ROW = 'display:flex;align-items:center;column-gap:0.375rem';

type Carry =
    | { kind: 'reveal'; frontier: Spring; start: number }
    | { kind: 'fade'; width: Spring; ghost: HTMLElement; start: number }
    | { kind: 'exit'; width: Spring; ghost: HTMLElement; start: number; exit: ClauseExit }
    | { kind: 'digit'; position: Spring; width: Spring; start: number };

interface Piece {
    readonly key: string;
    measure(): void;
    write(now: number, dt: number): boolean;
    restore(): void;
    carry(into: Map<string, Carry>): void;
}

class RevealPiece implements Piece {
    private readonly wrapper: HTMLSpanElement;
    private readonly inner: HTMLSpanElement;
    private frontier: Spring | null;
    private natural = 0;
    private readonly start: number;

    constructor(readonly key: string, nodes: readonly Node[], now: number, carry: Carry | undefined) {
        this.inner = span('display:inline-block;white-space:pre');
        this.wrapper = span(`${INLINE_BOX};width:0px;opacity:0`, this.inner);
        nodes[0].parentNode?.insertBefore(this.wrapper, nodes[0]);
        this.inner.append(...nodes);
        this.frontier = carry?.kind === 'reveal' ? carry.frontier : null;
        this.start = carry?.kind === 'reveal' ? carry.start : now;
    }

    measure(): void {
        this.natural = this.inner.offsetWidth;
        if (!this.frontier) this.frontier = new Spring(0, 0);
        this.frontier.target = this.natural + FEATHER;
    }

    write(now: number, dt: number): boolean {
        const frontier = this.frontier;
        if (!frontier) return true;
        frontier.step(dt);
        const reach = frontier.value;
        this.wrapper.style.width = `${Math.min(Math.max(reach, 0), this.natural)}px`;
        setMask(this.wrapper, `linear-gradient(var(--oc-to-inline-end), #000 ${reach - FEATHER}px, transparent ${reach}px)`);
        const opacity = clamp01((now - this.start) / REVEAL_FADE_MS);
        this.wrapper.style.opacity = String(opacity);
        return !(frontier.settled(0.5) && opacity >= 1);
    }

    restore(): void {
        unwrap(this.wrapper, this.inner);
    }

    carry(into: Map<string, Carry>): void {
        if (this.frontier) into.set(this.key, { kind: 'reveal', frontier: this.frontier, start: this.start });
    }
}

class FadePiece implements Piece {
    private readonly wrapper: HTMLSpanElement;
    private readonly inner: HTMLSpanElement;
    private readonly ghost: HTMLElement;
    private width: Spring | null;
    private readonly start: number;

    constructor(readonly key: string, nodes: readonly Node[], ghost: () => HTMLElement, now: number, carry: Carry | undefined, row: boolean) {
        const carried = carry?.kind === 'fade' ? carry : null;
        this.inner = span(row ? `${ROW};width:max-content;flex:none;opacity:0` : 'display:inline-block;white-space:pre;opacity:0');
        this.ghost = carried?.ghost ?? ghost();
        this.wrapper = row
            ? span(`${ROW};position:relative;overflow:clip;flex:0 1 auto;min-width:0`, this.inner, this.ghost)
            : span(`${INLINE_BOX};position:relative`, this.inner, this.ghost);
        nodes[0].parentNode?.insertBefore(this.wrapper, nodes[0]);
        this.inner.append(...nodes);
        this.width = carried?.width ?? null;
        this.start = carried?.start ?? now;
    }

    measure(): void {
        const next = this.inner.offsetWidth;
        if (!this.width) this.width = new Spring(this.ghost.offsetWidth, next);
        this.width.target = next;
    }

    write(now: number, dt: number): boolean {
        const width = this.width;
        if (!width) return true;
        width.step(dt);
        this.wrapper.style.width = `${Math.max(width.value, 0)}px`;
        const elapsed = now - this.start;
        this.ghost.style.opacity = String(fadeOut(elapsed));
        this.inner.style.opacity = String(fadeIn(elapsed));
        return !(width.settled(0.5) && elapsed >= FADE_END_MS);
    }

    restore(): void {
        this.ghost.remove();
        unwrap(this.wrapper, this.inner);
    }

    carry(into: Map<string, Carry>): void {
        if (this.width) into.set(this.key, { kind: 'fade', width: this.width, ghost: this.ghost, start: this.start });
    }
}

class ExitPiece implements Piece {
    private readonly wrapper: HTMLElement;
    private width: Spring | null;
    private readonly start: number;

    constructor(readonly key: string, readonly exit: ClauseExit, ghost: () => HTMLElement, place: (node: HTMLElement) => void, now: number, carry: Carry | undefined) {
        const carried = carry?.kind === 'exit' ? carry : null;
        this.wrapper = carried?.ghost ?? ghost();
        place(this.wrapper);
        this.width = carried?.width ?? null;
        this.start = carried?.start ?? now;
    }

    measure(): void {
        if (!this.width) this.width = new Spring(this.wrapper.scrollWidth, 0);
        this.width.target = 0;
    }

    write(now: number, dt: number): boolean {
        const width = this.width;
        if (!width) return true;
        width.step(dt);
        this.wrapper.style.width = `${Math.max(width.value, 0)}px`;
        const opacity = fadeOut(now - this.start);
        this.wrapper.style.opacity = String(opacity);
        return !(width.settled(0.5) && opacity <= 0);
    }

    restore(): void {
        this.wrapper.remove();
    }

    carry(into: Map<string, Carry>): void {
        if (this.width) into.set(this.key, { kind: 'exit', width: this.width, ghost: this.wrapper, start: this.start, exit: this.exit });
    }
}

const rollStart = (from: number | null, to: number | null, rising: boolean): [number, number] => {
    const source = from ?? to ?? 0;
    const target = to ?? from ?? 0;
    if (rising) return [source, target >= source ? target : target + 10];
    return [source + (target > source ? 10 : 0), target];
};

const retarget = (position: Spring, to: number, rising: boolean): void => {
    if (rising) {
        position.value = ((position.value % 10) + 10) % 10;
        if (position.value > 9.5) position.value -= 10;
        position.target = to >= position.value - 0.5 ? to : to + 10;
    } else {
        position.value = (((position.value % 10) + 10) % 10) + 10;
        position.target = to + 10 <= position.value + 0.5 ? to + 10 : to;
    }
};

class DigitCell {
    readonly cell: HTMLSpanElement;
    private readonly strip: HTMLSpanElement;
    private position: Spring;
    private width: Spring | null;
    private height = 0;
    private writtenWidth = Number.NaN;
    private readonly start: number;

    constructor(readonly key: string, private readonly from: number | null, private readonly to: number | null, rising: boolean, now: number, carry: Carry | undefined) {
        this.strip = span('position:absolute;top:0;inset-inline-start:0;display:block;white-space:pre', document.createTextNode(STRIP));
        const sizer = span('visibility:hidden', document.createTextNode(String(to ?? from ?? 0)));
        this.cell = span(`${INLINE_BOX};position:relative`, sizer, this.strip);
        setMask(this.cell, DIGIT_MASK);
        const carried = carry?.kind === 'digit' ? carry : null;
        if (carried) {
            this.position = carried.position;
            if (to !== null) retarget(this.position, to, rising);
        } else {
            const [value, target] = rollStart(from, to, rising);
            this.position = new Spring(value, target);
        }
        this.width = carried?.width ?? null;
        this.start = carried?.start ?? now;
    }

    private glyphWidth(digit: number): number {
        const text = this.strip.firstChild;
        if (!(text instanceof Text)) return 0;
        const range = document.createRange();
        range.setStart(text, digit * 2);
        range.setEnd(text, digit * 2 + 1);
        return range.getBoundingClientRect().width;
    }

    measure(): void {
        this.height = this.cell.offsetHeight;
        const next = this.to === null ? 0 : this.glyphWidth(this.to);
        if (!this.width) this.width = new Spring(this.from === null ? 0 : this.glyphWidth(this.from), next);
        this.width.target = next;
    }

    write(now: number, dt: number): boolean {
        const width = this.width;
        if (!width) return true;
        this.position.step(dt);
        width.step(dt);
        const shown = Math.max(width.value, 0);
        if (Math.abs(shown - this.writtenWidth) >= WIDTH_WRITE_STEP_PX) {
            this.writtenWidth = shown;
            this.cell.style.width = `${shown}px`;
        }
        this.strip.style.transform = `translateY(${-this.position.value * this.height}px)`;
        const elapsed = now - this.start;
        if (this.to === null) this.cell.style.opacity = String(fadeOut(elapsed));
        else if (this.from === null) this.cell.style.opacity = String(clamp01(elapsed / REVEAL_FADE_MS));
        return !(this.position.settled(0.01) && width.settled(0.5) && elapsed >= REVEAL_FADE_MS);
    }

    carry(into: Map<string, Carry>): void {
        if (this.width) into.set(this.key, { kind: 'digit', position: this.position, width: this.width, start: this.start });
    }
}

type SlotMotion = { readonly slot: number; readonly from: FoldCount; readonly to: FoldCount; readonly change: CountChange | undefined };

class CountPiece implements Piece {
    private readonly swaps: { readonly original: Text; readonly shown: HTMLElement }[] = [];
    private readonly cells: DigitCell[] = [];
    private readonly fades: FadePiece[] = [];

    constructor(readonly key: string, texts: readonly Text[], slots: readonly SlotMotion[], now: number, carry: ReadonlyMap<string, Carry>) {
        for (const { slot, from, to, change } of slots) {
            const original = texts[slot];
            if (!original?.parentNode) continue;
            const rising = change?.rising ?? to.value >= from.value;
            const digits = span('unicode-bidi:isolate;direction:ltr');
            const before = String(from.value);
            const after = String(to.value);
            const length = Math.max(before.length, after.length);
            for (let position = length - 1; position >= 0; position--) {
                const a = position < before.length ? Number(before[before.length - 1 - position]) : null;
                const b = position < after.length ? Number(after[after.length - 1 - position]) : null;
                const key = `${this.key}:${slot}:${position}`;
                const carried = carry.get(key);
                if (a === b && !carried) {
                    if (b !== null) digits.append(document.createTextNode(String(b)));
                    continue;
                }
                const cell = new DigitCell(key, a, b, rising, now, carried);
                this.cells.push(cell);
                digits.append(cell.cell);
            }
            const common = sharedStart(from.suffix, to.suffix);
            const tail = document.createTextNode(to.suffix.slice(common));
            const shown = span('', document.createTextNode(to.prefix), digits, document.createTextNode(to.suffix.slice(0, common)), tail);
            original.parentNode.replaceChild(shown, original);
            this.swaps.push({ original, shown });
            const suffixKey = `${this.key}:${slot}:suffix`;
            const carriedSuffix = carry.get(suffixKey);
            if (from.suffix !== to.suffix || carriedSuffix) {
                this.fades.push(new FadePiece(suffixKey, [tail], () => ghostOf(GHOST_INLINE, [document.createTextNode(from.suffix.slice(common))]), now, carriedSuffix, false));
            }
        }
    }

    get empty(): boolean {
        return this.swaps.length === 0;
    }

    measure(): void {
        for (const cell of this.cells) cell.measure();
        for (const fade of this.fades) fade.measure();
    }

    write(now: number, dt: number): boolean {
        let running = false;
        for (const cell of this.cells) running = cell.write(now, dt) || running;
        for (const fade of this.fades) running = fade.write(now, dt) || running;
        return running;
    }

    restore(): void {
        for (const fade of this.fades) fade.restore();
        for (const { original, shown } of this.swaps) shown.parentNode?.replaceChild(original, shown);
    }

    carry(into: Map<string, Carry>): void {
        for (const cell of this.cells) cell.carry(into);
        for (const fade of this.fades) fade.carry(into);
    }
}

const active = new Set<FoldLabelMotion>();
let stopLoop: (() => void) | null = null;

const tick = (): boolean => {
    const now = performance.now();
    for (const motion of active) motion.measure();
    for (const motion of active) if (!motion.write(now)) active.delete(motion);
    if (active.size > 0) return true;
    stopLoop = null;
    return false;
};

const schedule = (motion: FoldLabelMotion): void => {
    active.add(motion);
    if (!stopLoop) stopLoop = onEachFrame(tick);
};

const nodesOf = (dom: FoldClauseDom): Node[] => (dom.lead ? [dom.lead, dom.body] : [dom.body]);

export class FoldLabelMotion {
    private label: FoldLabelDom | null = null;
    private pieces: Piece[] = [];
    private measured = true;
    private last = 0;

    constructor(private readonly host: HTMLElement, private readonly first: Node) {}

    show(label: FoldLabelDom, animate: boolean): void {
        const previous = this.label;
        this.label = label;
        const carry = this.settle();
        if (!previous || !animate || !this.host.isConnected || prefersReducedMotion()) {
            this.host.replaceChildren(this.first, ...label.nodes);
            return;
        }
        const now = performance.now();
        const change = diffFoldLabel(previous.clauses.map((dom) => dom.clause), label.clauses.map((dom) => dom.clause));
        const previousNodes = previous.nodes;
        const previousById = new Map(previous.clauses.map((dom) => [dom.clause.id, dom]));
        const nextById = new Map(label.clauses.map((dom) => [dom.clause.id, dom]));
        if (change.kind === 'whole' || carry.has('whole')) {
            const ghost = () => ghostOf(`${ROW};position:absolute;top:0;bottom:0;inset-inline-start:0;width:max-content;pointer-events:none`, previousNodes);
            this.host.replaceChildren(this.first, ...label.nodes);
            if (label.nodes.length > 0) this.pieces.push(new FadePiece('whole', label.nodes, ghost, now, carry.get('whole'), true));
        } else {
            const ghosts = new Map<string, () => HTMLElement>();
            const ghostFor = (id: string, style: string) => () => {
                const dom = previousById.get(id);
                return ghostOf(style, dom ? nodesOf(dom) : []);
            };
            const changes = change.kind === 'clauses' ? change.clauses : label.clauses.map((dom): ClauseChange => ({ kind: 'same', id: dom.clause.id, lead: 'same' }));
            for (const item of changes) if (item.kind === 'word') ghosts.set(item.id, ghostFor(item.from, GHOST_INLINE));
            const exits = new Map<string, ClauseExit>();
            if (change.kind === 'clauses') for (const exit of change.exits) exits.set(exit.id, exit);
            for (const [key, carried] of carry) {
                if (carried.kind === 'exit' && key.startsWith('exit:') && !nextById.has(carried.exit.id) && !exits.has(carried.exit.id)) exits.set(carried.exit.id, carried.exit);
            }
            const exitGhosts = new Map([...exits.keys()].map((id) => [id, ghostFor(id, `${INLINE_BOX};pointer-events:none`)]));
            this.host.replaceChildren(this.first, ...label.nodes);
            const entering = changes.flatMap((item) => (item.kind === 'enter' || carry.has(`reveal:${item.id}`) ? [nextById.get(item.id)?.body] : []));
            for (const item of changes) {
                const dom = nextById.get(item.id);
                if (dom) this.clausePieces(item, dom, previousById.get(item.kind === 'word' ? item.from : item.id), ghosts.get(item.id), entering, carry, now);
            }
            for (const exit of exits.values()) {
                const make = exitGhosts.get(exit.id);
                if (make) this.pieces.push(new ExitPiece(`exit:${exit.id}`, exit, make, (node) => this.place(node, exit, nextById), now, carry.get(`exit:${exit.id}`)));
            }
        }
        if (this.pieces.length === 0) return;
        this.measured = false;
        this.last = now;
        schedule(this);
    }

    private clausePieces(item: ClauseChange, dom: FoldClauseDom, previous: FoldClauseDom | undefined, ghost: (() => HTMLElement) | undefined, entering: readonly (Node | undefined)[], carry: ReadonlyMap<string, Carry>, now: number): void {
        const id = dom.clause.id;
        if (item.kind === 'word' || carry.has(`word:${id}`)) {
            this.pieces.push(new FadePiece(`word:${id}`, nodesOf(dom), ghost ?? (() => ghostOf(GHOST_INLINE, [])), now, carry.get(`word:${id}`), false));
            return;
        }
        if (item.kind === 'enter' || carry.has(`reveal:${id}`)) {
            if (entering.some((body) => body && body !== dom.body && body.contains(dom.body))) return;
            this.pieces.push(new RevealPiece(`reveal:${id}`, nodesOf(dom), now, carry.get(`reveal:${id}`)));
            return;
        }
        const lead = item.lead;
        if (dom.lead && (lead === 'enter' || carry.has(`lead:${id}`))) this.pieces.push(new RevealPiece(`lead:${id}`, [dom.lead], now, carry.get(`lead:${id}`)));
        if (!dom.lead && ((lead === 'exit' && previous?.lead) || carry.has(`leadexit:${id}`))) {
            const leadGhost = previous?.lead ? [previous.lead] : [];
            const body = dom.body;
            this.pieces.push(new ExitPiece(`leadexit:${id}`, { id, after: null, before: id }, () => ghostOf(`${INLINE_BOX};pointer-events:none`, leadGhost), (node) => body.parentNode?.insertBefore(node, body), now, carry.get(`leadexit:${id}`)));
        }
        if (!previous) return;
        const changes = item.kind === 'count' ? item.counts : [];
        const slots: SlotMotion[] = [];
        dom.clause.counts.forEach((to, slot) => {
            const change = changes.find((candidate) => candidate.slot === slot);
            const carried = [...carry.keys()].some((key) => key.startsWith(`count:${id}:${slot}:`));
            const from = previous.clause.counts[slot] ?? to;
            if (change || carried) slots.push({ slot, from: change ? from : to, to, change });
        });
        if (slots.length === 0) return;
        const piece = new CountPiece(`count:${id}`, dom.counts, slots, now, carry);
        if (!piece.empty) this.pieces.push(piece);
    }

    private place(node: HTMLElement, exit: ClauseExit, nextById: ReadonlyMap<string, FoldClauseDom>): void {
        const after = exit.after ? nextById.get(exit.after) : undefined;
        if (after?.body.parentNode) {
            after.body.parentNode.insertBefore(node, after.body.nextSibling);
            return;
        }
        const before = exit.before ? nextById.get(exit.before) : undefined;
        const anchor = before ? nodesOf(before)[0] : undefined;
        if (anchor?.parentNode) anchor.parentNode.insertBefore(node, anchor);
        else this.host.append(node);
    }

    measure(): void {
        if (this.measured) return;
        this.measured = true;
        for (const piece of this.pieces) piece.measure();
    }

    write(now: number): boolean {
        if (!this.host.isConnected) {
            this.settle();
            return false;
        }
        const dt = Math.max(0, now - this.last) / 1000;
        this.last = now;
        this.pieces = this.pieces.filter((piece) => {
            if (piece.write(now, dt)) return true;
            piece.restore();
            return false;
        });
        return this.pieces.length > 0;
    }

    private settle(): Map<string, Carry> {
        const carry = new Map<string, Carry>();
        for (const piece of [...this.pieces].reverse()) {
            piece.carry(carry);
            piece.restore();
        }
        this.pieces = [];
        active.delete(this);
        return carry;
    }

    dispose(): void {
        this.settle();
        this.label = null;
    }
}

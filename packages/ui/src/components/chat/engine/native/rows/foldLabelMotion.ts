import { prefersReducedMotion } from '@/lib/layoutAnimation';
import { onEachFrame } from '@/lib/timing/onEachFrame';
import { diffFoldLabel, type ClauseChange, type ClauseExit, type FoldClause } from './foldLabel';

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
const OUT_MS = 90;
const IN_DELAY_MS = 60;
const IN_MS = 90;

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
    | { kind: 'exit'; width: Spring; ghost: HTMLElement; start: number; exit: ClauseExit };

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

export type FoldCount = { readonly prefix: string; readonly value: number; readonly suffix: string };

export type FoldClause = {
    readonly id: string;
    readonly lead: string;
    readonly text: string;
    readonly frame: string;
    readonly counts: readonly FoldCount[];
};

export type DigitRoll = { readonly position: number; readonly from: number | null; readonly to: number | null };

export type CountChange = {
    readonly slot: number;
    readonly rising: boolean;
    readonly digits: readonly DigitRoll[];
    readonly suffix: boolean;
};

export type LeadChange = 'same' | 'enter' | 'exit' | 'swap';

export type ClauseChange =
    | { readonly kind: 'same'; readonly id: string; readonly lead: LeadChange }
    | { readonly kind: 'count'; readonly id: string; readonly lead: LeadChange; readonly counts: readonly CountChange[] }
    | { readonly kind: 'word'; readonly id: string; readonly from: string }
    | { readonly kind: 'enter'; readonly id: string };

export type ClauseExit = { readonly id: string; readonly after: string | null; readonly before: string | null };

export type FoldLabelChange =
    | { readonly kind: 'none' }
    | { readonly kind: 'whole' }
    | { readonly kind: 'clauses'; readonly clauses: readonly ClauseChange[]; readonly exits: readonly ClauseExit[] };

const COUNT_SLOT = '{count}';

export const countIn = (template: string, text: string, value: number): FoldCount | null => {
    const at = template.indexOf(COUNT_SLOT);
    if (at < 0 || template.indexOf(COUNT_SLOT, at + COUNT_SLOT.length) >= 0) return null;
    const prefix = template.slice(0, at);
    const suffix = template.slice(at + COUNT_SLOT.length);
    return prefix + String(value) + suffix === text ? { prefix, value, suffix } : null;
};

const JOINED = /[\p{Script=Arabic}\p{Script=Syriac}\p{Script=Nko}\p{Script=Mongolian}\p{M}]/u;

export const sharedStart = (a: string, b: string): number => {
    let common = 0;
    while (common < Math.min(a.length, b.length) && a[common] === b[common]) common++;
    if (common === 0 || (common === a.length && common === b.length)) return common;
    if (!JOINED.test(a.slice(common - 1, common + 1)) && !JOINED.test(b.slice(common - 1, common + 1))) return common;
    return a.lastIndexOf(' ', common - 1) + 1;
};

const digitRolls = (from: number, to: number): DigitRoll[] => {
    const before = String(from);
    const after = String(to);
    const rolls: DigitRoll[] = [];
    for (let position = 0; position < Math.max(before.length, after.length); position++) {
        const a = position < before.length ? Number(before[before.length - 1 - position]) : null;
        const b = position < after.length ? Number(after[after.length - 1 - position]) : null;
        if (a !== b) rolls.push({ position, from: a, to: b });
    }
    return rolls;
};

const countChanges = (previous: FoldClause, next: FoldClause): CountChange[] | null => {
    if (previous.frame !== next.frame || previous.counts.length !== next.counts.length || previous.counts.length === 0) return null;
    const changes: CountChange[] = [];
    for (let slot = 0; slot < next.counts.length; slot++) {
        const a = previous.counts[slot];
        const b = next.counts[slot];
        if (a.prefix !== b.prefix) return null;
        const suffix = a.suffix !== b.suffix;
        if (a.value === b.value && !suffix) continue;
        changes.push({ slot, rising: b.value >= a.value, digits: digitRolls(a.value, b.value), suffix });
    }
    return changes;
};

const leadChange = (previous: string, next: string): LeadChange => {
    if (previous === next) return 'same';
    if (previous === '') return 'enter';
    return next === '' ? 'exit' : 'swap';
};

const sameClause = (a: FoldClause, b: FoldClause): boolean => a.id === b.id && a.lead === b.lead && a.text === b.text;

export const diffFoldLabel = (previous: readonly FoldClause[], next: readonly FoldClause[]): FoldLabelChange => {
    if (previous.length === next.length && previous.every((clause, index) => sameClause(clause, next[index]))) return { kind: 'none' };
    if (previous.length === 0 || next.length === 0) return { kind: 'whole' };
    const previousById = new Map(previous.map((clause) => [clause.id, clause]));
    const nextIds = new Set(next.map((clause) => clause.id));
    const paired = new Map<string, string>();
    next.forEach((clause, index) => {
        const old = previous[index];
        if (!previousById.has(clause.id) && old && !nextIds.has(old.id)) paired.set(clause.id, old.id);
    });
    const clauses = next.map((clause): ClauseChange => {
        const old = previousById.get(clause.id);
        const from = paired.get(clause.id);
        if (from !== undefined) return { kind: 'word', id: clause.id, from };
        if (!old) return { kind: 'enter', id: clause.id };
        const lead = leadChange(old.lead, clause.lead);
        if (old.text === clause.text) return { kind: 'same', id: clause.id, lead };
        const counts = countChanges(old, clause);
        return counts ? { kind: 'count', id: clause.id, lead, counts } : { kind: 'word', id: clause.id, from: clause.id };
    });
    if (clauses[0].kind === 'word' || clauses.every((change) => change.kind === 'enter')) return { kind: 'whole' };
    const shownAs = new Map<string, string>();
    for (const [to, from] of paired) shownAs.set(from, to);
    for (const clause of previous) if (nextIds.has(clause.id)) shownAs.set(clause.id, clause.id);
    const exits: ClauseExit[] = [];
    previous.forEach((clause, index) => {
        if (shownAs.has(clause.id)) return;
        const after = previous.slice(0, index).reverse().find((other) => shownAs.has(other.id));
        const before = previous.slice(index + 1).find((other) => shownAs.has(other.id));
        exits.push({ id: clause.id, after: after ? shownAs.get(after.id) ?? null : null, before: before ? shownAs.get(before.id) ?? null : null });
    });
    return { kind: 'clauses', clauses, exits };
};

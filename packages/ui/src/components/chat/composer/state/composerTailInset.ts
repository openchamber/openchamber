
const FLOATING_COMPOSER_GAP_PX = 80;
const FLOATING_COMPOSER_GROWTH_ALLOWANCE_PX = 88;
const FLOATING_COMPOSER_DEFAULT_HEIGHT = 128;
const RESTED_MODEL_LINE_HEIGHT_PX = 36;
export const FLOATING_COMPOSER_DEFAULT_TAIL_INSET_PX = FLOATING_COMPOSER_DEFAULT_HEIGHT + FLOATING_COMPOSER_GAP_PX;

const restingHeights = new WeakMap<HTMLElement, number>();
const persistentHeights = new WeakMap<HTMLElement, number>();
const columnsWithRestedModelLine = new WeakSet<HTMLElement>();

export const resolveComposerTailInset = (restingHeight: number, height: number): number => Math.max(
    restingHeight + FLOATING_COMPOSER_GAP_PX,
    height + FLOATING_COMPOSER_GAP_PX - FLOATING_COMPOSER_GROWTH_ALLOWANCE_PX,
);

// The model line a closed phone composer hides comes back as it grows. It counts as
// part of the resting composer then, or opening alone would use up the growth allowance.
const restingHeightAt = (column: HTMLElement, resting: number, height: number): number => (
    columnsWithRestedModelLine.has(column) && height > resting
        ? Math.min(height, resting + RESTED_MODEL_LINE_HEIGHT_PX)
        : resting
);

export const recordRestedModelLine = (column: HTMLElement): void => {
    columnsWithRestedModelLine.add(column);
};

export const recordComposerSlotHeight = (column: HTMLElement, height: number, composer = true, persistentHeight = 0) => {
    const persistent = Math.max(0, persistentHeight);
    const previous = restingHeights.get(column);
    if (!composer) {
        if (previous === undefined) return { tailInset: resolveComposerTailInset(FLOATING_COMPOSER_DEFAULT_HEIGHT, height), grown: false };
        const effectiveResting = previous + persistent;
        return { tailInset: resolveComposerTailInset(restingHeightAt(column, effectiveResting, height), height), grown: height > effectiveResting };
    }
    const baseHeight = Math.max(0, height - persistent);
    const resting = baseHeight > 0 ? Math.min(previous ?? baseHeight, baseHeight) : previous;
    if (resting === undefined) {
        return { tailInset: FLOATING_COMPOSER_DEFAULT_TAIL_INSET_PX, grown: false };
    }
    restingHeights.set(column, resting);
    persistentHeights.set(column, persistent);
    const effectiveResting = resting + persistent;
    return { tailInset: resolveComposerTailInset(restingHeightAt(column, effectiveResting, height), height), grown: height > effectiveResting };
};

export const forgetComposerSlot = (column: HTMLElement): void => {
    restingHeights.delete(column);
    persistentHeights.delete(column);
    columnsWithRestedModelLine.delete(column);
    workingCarry.delete(column);
};

export const composerTailInsetFor = (column: HTMLElement, height: number): number => {
    const resting = restingHeights.get(column);
    const effectiveResting = resting === undefined ? height : resting + (persistentHeights.get(column) ?? 0);
    return resolveComposerTailInset(restingHeightAt(column, Math.min(effectiveResting, height), height), height);
};

const workingCarry = new WeakMap<HTMLElement, number>();

export const workingTailInset = (column: HTMLElement, tailInset: number, height: number, working: boolean): number => {
    const whole = height + FLOATING_COMPOSER_GAP_PX;
    if (!working) {
        workingCarry.delete(column);
        return tailInset;
    }
    const extra = Math.max(0, whole - tailInset);
    const carry = Math.min(workingCarry.get(column) ?? extra, extra);
    workingCarry.set(column, carry);
    return Math.max(tailInset, whole - carry);
};

export const settleWorkingTailInset = (column: HTMLElement): void => {
    if (workingCarry.has(column)) workingCarry.set(column, 0);
};

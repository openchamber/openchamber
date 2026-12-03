type FoldInteraction = {
    hold: () => void;
    release: () => void;
    readonly pagesShown: boolean;
    subscribe: (listener: () => void) => () => void;
};

const folds = new WeakMap<Element, FoldInteraction>();

export const registerFoldInteraction = (element: Element, interaction: FoldInteraction): (() => void) => {
    folds.set(element, interaction);
    return () => {
        if (folds.get(element) === interaction) folds.delete(element);
    };
};

export const foldInteractionOf = (node: Element | null): FoldInteraction | null => {
    const fold = node?.closest('[data-live-turn-activity]');
    return fold ? folds.get(fold) ?? null : null;
};

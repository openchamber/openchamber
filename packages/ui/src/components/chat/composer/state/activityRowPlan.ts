export interface ActivityRowSizes {
    width: number;
    gap: number;
    status: { phrase: number; model: number };
    pill: { words: number; icons: readonly number[]; end: number; more: number } | null;
}

export interface ActivityRowPlan {
    model: boolean;
    words: boolean;
    kept: number;
    pillWidth: number;
}

export const planActivityRow = ({ width, gap, status, pill }: ActivityRowSizes): ActivityRowPlan => {
    if (!pill) return { model: status.model <= width, words: true, kept: 0, pillWidth: 0 };
    const all = pill.icons.length;
    if (status.model + gap + pill.words <= width) return { model: true, words: true, kept: all, pillWidth: pill.words };

    const iconsWidth = (kept: number) => pill.icons.slice(0, kept).reduce((sum, icon) => sum + icon, pill.end + (kept < all ? pill.more : 0));
    let kept = all;
    while (kept > 1 && status.phrase + gap + iconsWidth(kept) > width) kept--;
    const pillWidth = iconsWidth(kept);
    return { model: status.model + gap + pillWidth <= width, words: false, kept, pillWidth };
};

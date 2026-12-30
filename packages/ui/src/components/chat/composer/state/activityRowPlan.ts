export interface ActivityRowSizes {
    width: number;
    gap: number;
    phone: boolean;
    status: { phrase: number; model: number };
    pill: { named: readonly number[]; icons: readonly number[]; quick: number; end: number; more: number } | null;
}

export interface ActivityRowPlan {
    model: boolean;
    named: number;
    quick: boolean;
    kept: number;
    pillWidth: number;
}

const sum = (widths: readonly number[]) => widths.reduce((total, width) => total + width, 0);

export const planActivityRow = ({ width, gap, phone, status, pill }: ActivityRowSizes): ActivityRowPlan => {
    if (!pill) return { model: status.model <= width, named: 0, quick: false, kept: 0, pillWidth: 0 };
    const all = pill.icons.length;
    const fits = (statusWidth: number, pillWidth: number) => statusWidth + gap + pillWidth <= width;
    const pillOf = (named: number, quick: boolean, kept: number) => ({
        named,
        quick,
        kept,
        pillWidth: sum(pill.named.slice(0, named)) + sum(pill.icons.slice(named, kept)) + (quick ? pill.quick : 0) + pill.end + (kept < all ? pill.more : 0),
    });
    const finish = (pillPlan: ReturnType<typeof pillOf>): ActivityRowPlan => ({ model: fits(status.model, pillPlan.pillWidth), ...pillPlan });

    const whole = pillOf(all, true, all);
    if (fits(status.model, whole.pillWidth)) return finish(whole);
    if (!phone) {
        for (let named = all; named > 0; named--) {
            const shorter = pillOf(named, true, all);
            if (fits(status.phrase, shorter.pillWidth)) return finish(shorter);
        }
        const withoutQuick = pillOf(1, false, all);
        if (fits(status.phrase, withoutQuick.pillWidth)) return finish(withoutQuick);
    }
    let kept = all;
    while (kept > 1 && !fits(status.phrase, pillOf(0, false, kept).pillWidth)) kept--;
    return finish(pillOf(0, false, kept));
};

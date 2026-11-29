type DismissDetails = { readonly reason: string; readonly event?: Event; cancel(): void };

export function pressOnAnchor(anchor: Element, details: DismissDetails): boolean {
    if (details.reason !== 'outside-press') return false;
    const target = details.event?.target;
    if (!(target instanceof Node) || !anchor.contains(target)) return false;
    details.cancel();
    return true;
}

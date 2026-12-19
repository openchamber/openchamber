export function isTerminalAltGraphText(
  event: Pick<KeyboardEvent, 'getModifierState' | 'key'>,
): boolean {
  return event.getModifierState('AltGraph') && [...event.key].length === 1;
}

export class CapturedTerminalKeys {
  private readonly codes = new Set<string>();

  consumePress(event: KeyboardEvent): boolean {
    if (!event.repeat) this.codes.delete(event.code);
    if (!event.defaultPrevented && !this.codes.has(event.code)) return false;

    this.codes.add(event.code);
    event.preventDefault();
    event.stopPropagation();
    return true;
  }

  consumeRelease(code: string): boolean {
    return this.codes.delete(code);
  }
}

export type HostKeyboardEventInit = EventInit & {
  key?: string;
  code?: string;
  location?: number;
  ctrlKey?: boolean;
  shiftKey?: boolean;
  altKey?: boolean;
  metaKey?: boolean;
  repeat?: boolean;
  isComposing?: boolean;
  keyCode?: number;
  charCode?: number;
  which?: number;
};

class HostKeyboardEvent extends Event {
  static readonly DOM_KEY_LOCATION_STANDARD = 0;
  static readonly DOM_KEY_LOCATION_LEFT = 1;
  static readonly DOM_KEY_LOCATION_RIGHT = 2;
  static readonly DOM_KEY_LOCATION_NUMPAD = 3;

  readonly key: string;
  readonly code: string;
  readonly location: number;
  readonly ctrlKey: boolean;
  readonly shiftKey: boolean;
  readonly altKey: boolean;
  readonly metaKey: boolean;
  readonly repeat: boolean;
  readonly isComposing: boolean;
  readonly keyCode: number;
  readonly charCode: number;
  readonly which: number;

  constructor(type: string, init: HostKeyboardEventInit = {}) {
    super(type, init);
    this.key = init.key ?? "";
    this.code = init.code ?? "";
    this.location = init.location ?? 0;
    this.ctrlKey = init.ctrlKey ?? false;
    this.shiftKey = init.shiftKey ?? false;
    this.altKey = init.altKey ?? false;
    this.metaKey = init.metaKey ?? false;
    this.repeat = init.repeat ?? false;
    this.isComposing = init.isComposing ?? false;
    this.keyCode = init.keyCode ?? 0;
    this.charCode = init.charCode ?? 0;
    this.which = init.which ?? 0;
  }

  getModifierState(key: string): boolean {
    switch (key) {
      case "Control": return this.ctrlKey;
      case "Shift": return this.shiftKey;
      case "Alt": return this.altKey;
      case "Meta": return this.metaKey;
      default: return false;
    }
  }
}

if (!("KeyboardEvent" in globalThis)) Object.defineProperty(globalThis, "KeyboardEvent", { value: HostKeyboardEvent, writable: true, configurable: true });

declare global {
  interface KeyboardEvent {
    readonly key: string;
    readonly code: string;
    readonly location: number;
    readonly ctrlKey: boolean;
    readonly shiftKey: boolean;
    readonly altKey: boolean;
    readonly metaKey: boolean;
    readonly repeat: boolean;
    readonly isComposing: boolean;
    readonly keyCode: number;
    readonly charCode: number;
    readonly which: number;
    getModifierState(key: string): boolean;
  }

  var KeyboardEvent: {
    readonly prototype: KeyboardEvent;
    new (type: string, init?: HostKeyboardEventInit): KeyboardEvent;
    readonly DOM_KEY_LOCATION_STANDARD: 0;
    readonly DOM_KEY_LOCATION_LEFT: 1;
    readonly DOM_KEY_LOCATION_RIGHT: 2;
    readonly DOM_KEY_LOCATION_NUMPAD: 3;
  };
}

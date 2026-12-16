import {
  eventMatchesHeldSequenceKey,
  eventMatchesShortcut,
  normalizeCombo,
  parseShortcut,
  UNASSIGNED_SHORTCUT,
  type ShortcutCombo,
} from './bindings';
import { type ShortcutHandler, ShortcutRegistry } from './registry';
import type { ShortcutActionId } from './schema';
import { isIMECompositionEvent } from '../ime';

const SEQUENCE_TIMEOUT_MS = 3000;
const MODIFIER_KEYS = new Set(['alt', 'control', 'meta', 'shift']);

export interface ShortcutDispatcherOptions {
  registry: ShortcutRegistry;
  getBinding: (actionId: ShortcutActionId) => ShortcutCombo;
  actionIds?: readonly ShortcutActionId[];
  canStartSequence?: (event: KeyboardEvent) => boolean;
  now?: () => number;
  timeoutMs?: number;
}

interface BindingMatch {
  chords: string[];
  handler: ShortcutHandler;
}

const parsedBindings = new Map<ShortcutCombo, { binding: ShortcutCombo; parsed: ReturnType<typeof parseShortcut> }>();
const parseBinding = (combo: ShortcutCombo) => {
  let entry = parsedBindings.get(combo);
  if (!entry) {
    const binding = normalizeCombo(combo);
    entry = { binding, parsed: parseShortcut(binding) };
    parsedBindings.set(combo, entry);
  }
  return entry;
};

export class ShortcutDispatcher {
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private prefix: string | undefined;
  private prefixHandlers = new Set<ShortcutHandler>();
  private prefixTarget: EventTarget | null = null;
  private expiresAt = 0;
  private prefixSuspensionVersion = 0;
  private readonly capturedPrefixEvents = new WeakSet<KeyboardEvent>();

  constructor(private readonly options: ShortcutDispatcherOptions) {
    this.now = options.now ?? Date.now;
    this.timeoutMs = options.timeoutMs ?? SEQUENCE_TIMEOUT_MS;
  }

  dispatch(event: KeyboardEvent): boolean {
    if (event.repeat || isIMECompositionEvent(event) || MODIFIER_KEYS.has(event.key.toLowerCase())) {
      return false;
    }
    if (event.key === 'Escape' && this.hasActivePrefix()) {
      return this.handleEscape();
    }
    this.hasActivePrefix();

    const matches = this.getMatches();
    if (this.prefix) {
      const pending = this.getPrefixMatches(matches, event);
      if (pending.length > 0) {
        this.clear();
        return this.invoke(pending, event);
      }
      this.clear();
    }

    const singles = matches.filter((match) => (
      match.chords.length === 1 && eventMatchesShortcut(event, match.chords[0])
    ));
    if (singles.length > 0 && this.invoke(singles, event)) {
      return true;
    }

    const leader = matches.find((match) => (
      match.chords.length === 2 && eventMatchesShortcut(event, match.chords[0])
    ));
    if (leader && this.options.canStartSequence?.(event) !== false) {
      this.prefix = leader.chords[0];
      this.prefixHandlers = new Set(matches
        .filter((match) => match.chords.length === 2 && match.chords[0] === this.prefix)
        .map((match) => match.handler));
      this.prefixTarget = event.target;
      this.expiresAt = this.now() + this.timeoutMs;
      this.prefixSuspensionVersion = this.options.registry.getSuspensionVersion();
      return true;
    }
    return false;
  }

  clear(): void {
    this.prefix = undefined;
    this.prefixHandlers = new Set();
    this.prefixTarget = null;
    this.expiresAt = 0;
    this.prefixSuspensionVersion = 0;
  }

  getActivePrefixTarget(): EventTarget | null {
    return this.hasActivePrefix() ? this.prefixTarget : null;
  }

  handleBlur(): void {
    this.clear();
  }

  handleEscape(): boolean {
    const hadPrefix = this.hasActivePrefix();
    this.clear();
    return hadPrefix;
  }

  hasActivePrefix(): boolean {
    if (!this.prefix) return false;
    if (
      this.now() >= this.expiresAt
      || this.prefixSuspensionVersion !== this.options.registry.getSuspensionVersion()
      || !this.getMatches().some((match) => this.isPendingSequence(match))
    ) {
      this.clear();
      return false;
    }
    return true;
  }

  dispatchActivePrefix(event: KeyboardEvent): boolean {
    this.capturedPrefixEvents.add(event);
    if (isIMECompositionEvent(event)) {
      if (event.repeat || MODIFIER_KEYS.has(event.key.toLowerCase()) || !this.hasActivePrefix()) {
        return false;
      }
      const pending = this.getPrefixMatches(this.getMatches(), event);
      this.clear();
      return pending.length > 0 ? this.invoke(pending, event) : false;
    }
    return this.dispatch(event);
  }

  consumeCapturedPrefixEvent(event: KeyboardEvent): boolean {
    if (!this.capturedPrefixEvents.has(event)) return false;
    this.capturedPrefixEvents.delete(event);
    return true;
  }

  private invoke(matches: BindingMatch[], event: KeyboardEvent): boolean {
    for (const match of matches) {
      if (match.handler(event) !== false) {
        return true;
      }
    }
    return false;
  }

  private getPrefixMatches(matches: BindingMatch[], event: KeyboardEvent): BindingMatch[] {
    const sequences = matches.filter((match) => this.isPendingSequence(match));
    const exact = sequences.filter((match) => eventMatchesShortcut(event, match.chords[1]));
    if (exact.length > 0) return exact;
    return sequences.filter((match) => eventMatchesHeldSequenceKey(event, match.chords[0], match.chords[1]));
  }

  private isPendingSequence(match: BindingMatch): boolean {
    return match.chords.length === 2 && match.chords[0] === this.prefix && this.prefixHandlers.has(match.handler);
  }

  private getMatches(): BindingMatch[] {
    const matches: BindingMatch[] = [];
    for (const actionId of this.options.actionIds ?? this.options.registry.actionIds()) {
      const handlers = this.options.registry.getAll(actionId);
      if (handlers.length === 0) continue;

      const { binding, parsed } = parseBinding(this.options.getBinding(actionId));
      if (!parsed || parsed.chords.some((chord) => !chord.key || chord.key === UNASSIGNED_SHORTCUT)) {
        continue;
      }

      const chords = binding.split(' ');
      for (const handler of handlers) matches.push({ chords, handler });
    }
    return matches;
  }
}

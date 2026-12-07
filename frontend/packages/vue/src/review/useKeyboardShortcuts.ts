import { onBeforeUnmount, onMounted, toValue, type MaybeRefOrGetter } from 'vue';

export type ShortcutHandlers = Readonly<Record<string, (() => void) | undefined>>;

export interface ShortcutOptions {
  readonly enabled?: MaybeRefOrGetter<boolean>;
  readonly target?: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>;
}

const TYPING_TAGS: ReadonlySet<string> = new Set(['INPUT', 'TEXTAREA', 'SELECT']);

export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return TYPING_TAGS.has(target.tagName) || target.isContentEditable || target.closest('[contenteditable=""],[contenteditable="true"],[role="dialog"]') !== null;
}

export function shortcutKey(event: Pick<KeyboardEvent, 'key'>): string {
  return event.key.length === 1 ? event.key.toLowerCase() : event.key;
}

export function useKeyboardShortcuts(handlers: MaybeRefOrGetter<ShortcutHandlers>, options: ShortcutOptions = {}) {
  const onKeydown = (event: Event) => {
    const key = event as KeyboardEvent;
    if (key.defaultPrevented || key.repeat || key.ctrlKey || key.metaKey || key.altKey) return;
    if (!(toValue(options.enabled) ?? true) || isTypingTarget(key.target)) return;
    const handler = toValue(handlers)[shortcutKey(key)];
    if (!handler) return;
    key.preventDefault();
    handler();
  };
  const target = () => options.target ?? globalThis.window;
  onMounted(() => target().addEventListener('keydown', onKeydown));
  onBeforeUnmount(() => target().removeEventListener('keydown', onKeydown));
}

export type ReviewAction = 'qualify' | 'disqualify' | 'alternative' | 'next' | 'previous';

export type ReviewKeys = Readonly<Record<ReviewAction, string>>;

export const DEFAULT_REVIEW_KEYS: ReviewKeys = { qualify: 'q', disqualify: 'd', alternative: 'a', next: 'n', previous: 'p' };

export function reviewHandlers(actions: Partial<Record<ReviewAction, () => void>>, keys: ReviewKeys = DEFAULT_REVIEW_KEYS): ShortcutHandlers {
  return Object.fromEntries(
    (Object.keys(keys) as ReviewAction[]).flatMap((action) => {
      const handler = actions[action];
      return handler ? [[shortcutKey({ key: keys[action] }), handler]] : [];
    }),
  );
}

export function useReviewShortcuts(
  actions: MaybeRefOrGetter<Partial<Record<ReviewAction, () => void>>>,
  keys: MaybeRefOrGetter<ReviewKeys> = DEFAULT_REVIEW_KEYS,
  options: ShortcutOptions = {},
) {
  useKeyboardShortcuts(() => reviewHandlers(toValue(actions), toValue(keys)), options);
}

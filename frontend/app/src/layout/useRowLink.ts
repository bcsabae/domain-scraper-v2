import { toValue, type MaybeRefOrGetter } from 'vue';
import { useRouter, type RouteLocationRaw } from 'vue-router';

const INTERACTIVE = 'a, button, input, select, textarea, label, summary, [role="checkbox"], [role="button"], [role="combobox"], [contenteditable="true"]';

export function useRowLink(target: MaybeRefOrGetter<RouteLocationRaw>) {
  const router = useRouter();
  return (event: MouseEvent) => {
    if (event.target instanceof Element && event.target.closest(INTERACTIVE)) return;
    if (window.getSelection()?.toString()) return;
    void router.push(toValue(target));
  };
}

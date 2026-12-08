import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue';

const MIN_HEIGHT = 320;
const BORDERS = 2;

export function useFillHeight(root: Ref<HTMLElement | null>, box: Ref<HTMLElement | null>, below: Ref<HTMLElement | null>, enabled: () => boolean, gap: () => number) {
  const height = ref<number | null>(null);
  let observer: ResizeObserver | null = null;

  const measure = () => {
    if (!enabled() || !box.value) {
      height.value = null;
      return;
    }
    const top = box.value.getBoundingClientRect().top + window.scrollY;
    const footer = below.value?.offsetHeight ?? 0;
    height.value = Math.max(MIN_HEIGHT, Math.floor(window.innerHeight - top - footer - BORDERS - gap()));
  };

  onMounted(() => {
    measure();
    window.addEventListener('resize', measure);
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(measure);
      observer.observe(document.body);
      if (root.value) observer.observe(root.value);
    }
  });

  onBeforeUnmount(() => {
    window.removeEventListener('resize', measure);
    observer?.disconnect();
  });

  return { height, measure };
}

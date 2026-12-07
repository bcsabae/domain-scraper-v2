<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { ExternalLink } from 'lucide-vue-next';
import { combineReads, crawlScreenshots, siteHome, siteLinks, useLatestCrawl, useSignedScreenshots, useSiteLinkRules, type SiteLinkRule } from '@crm/vue';
import StateView from '../parts/StateView.vue';
import StatusChip from '../parts/StatusChip.vue';
import { jobErrorText } from '../parts/format';
import { siteLinkLabel } from './siteLinks';

const props = withDefaults(defineProps<{ companyId: string | null | undefined; linkRules?: readonly SiteLinkRule[] | null }>(), { linkRules: null });

const crawl = useLatestCrawl(() => props.companyId);
const shots = computed(() => crawlScreenshots(crawl.run.value));
const signed = useSignedScreenshots(() => shots.value.map((s) => s.path));
const selectedKind = ref<string | null>(null);
watch(shots, (list) => {
  if (!list.some((s) => s.kind === selectedKind.value)) selectedKind.value = list[0]?.kind ?? null;
});
const selected = computed(() => shots.value.find((s) => s.kind === selectedKind.value) ?? shots.value[0] ?? null);
const selectedUrl = computed(() => (selected.value ? (signed.urls.value[selected.value.path] ?? null) : null));
const profileRules = useSiteLinkRules();
const home = computed(() => siteHome((crawl.run.value ?? crawl.latest.value)?.identifier));
const links = computed(() => siteLinks(crawl.run.value, props.linkRules ?? profileRules.value));
const attempt = computed(() => crawl.newerAttempt.value);
const attemptText = computed(() => {
  const run = attempt.value;
  if (!run) return null;
  const prefix = crawl.run.value ? 'Last recrawl' : 'Last crawl';
  return `${prefix} ${run.status === 'failed' ? 'failed' : `ended ${run.status}`}${run.error ? `: ${jobErrorText(run.error)}` : '.'}`;
});
const reads = combineReads(crawl, signed);
</script>

<template>
  <section class="flex flex-col gap-3" aria-label="Website preview">
    <StateView :loading="crawl.isLoading.value" :error="reads.error.value" :empty="!crawl.latest.value" empty-text="The website has not been crawled yet." @retry="reads.refetch()">
      <div class="flex flex-wrap items-center gap-2 text-sm">
        <StatusChip v-if="crawl.run.value" label="Crawl" :status="crawl.run.value.status" />
        <a v-if="home" :href="home" target="_blank" rel="noopener noreferrer" class="inline-flex items-center gap-1 font-medium text-primary hover:underline">
          Open site <ExternalLink class="size-3" aria-hidden="true" />
        </a>
        <a
          v-for="link in links"
          :key="link.type"
          :href="link.url"
          target="_blank"
          rel="noopener noreferrer"
          class="rounded-full bg-muted px-2 py-0.5 text-xs hover:underline"
        >{{ siteLinkLabel(link.type) }}</a>
      </div>
      <p v-if="attemptText" class="rounded-md bg-warning/18 px-2 py-1 text-xs" role="status">{{ attemptText }}</p>
      <div v-if="shots.length > 1" class="flex gap-1" role="tablist" aria-label="Screenshots">
        <button
          v-for="shot in shots"
          :key="shot.kind"
          type="button"
          role="tab"
          :aria-selected="shot.kind === selected?.kind"
          class="rounded-md px-2 py-1 text-xs capitalize aria-selected:bg-primary aria-selected:text-primary-foreground hover:bg-muted"
          @click="selectedKind = shot.kind"
        >{{ shot.kind }}</button>
      </div>
      <p v-if="shots.length === 0" class="rounded-md border border-dashed border-border py-10 text-center text-sm text-muted-foreground">No screenshot from this crawl.</p>
      <figure v-else-if="selected" class="overflow-hidden rounded-md border border-border bg-muted">
        <img v-if="selectedUrl" :src="selectedUrl" :alt="`Screenshot of the ${selected.kind} page`" :width="selected.width ?? undefined" :height="selected.height ?? undefined" class="block h-auto w-full" />
        <StateView v-else-if="signed.isLoading.value" loading loading-text="Loading screenshot…" />
        <p v-else class="py-10 text-center text-sm text-muted-foreground">This screenshot is not available.</p>
        <figcaption v-if="selected.pageUrl" class="truncate border-t border-border bg-surface px-2 py-1 text-xs text-muted-foreground">{{ selected.pageUrl }}</figcaption>
      </figure>
    </StateView>
  </section>
</template>

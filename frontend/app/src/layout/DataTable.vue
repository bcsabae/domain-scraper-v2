<script setup lang="ts">
defineProps<{ label: string }>();
</script>

<template>
  <div class="rounded-md border border-border bg-surface">
    <table
      :aria-label="label"
      class="w-full border-separate border-spacing-0 text-sm [&_td]:border-b [&_td]:border-border [&_td]:px-3 [&_td]:py-2 [&_td]:align-middle [&_tbody_tr:last-child_td]:border-b-0 [&_tbody_tr:hover]:bg-muted/50 [&_th]:sticky [&_th]:top-0 [&_th]:z-10 [&_th]:border-b [&_th]:border-border [&_th]:bg-surface [&_th]:px-3 [&_th]:py-2 [&_th]:text-left [&_th]:whitespace-nowrap [&_th]:text-xs [&_th]:font-medium [&_th]:text-muted-foreground [&_th:first-child]:rounded-tl-md [&_th:last-child]:rounded-tr-md [&_[data-align=end]]:text-right"
    >
      <thead>
        <slot name="head" />
      </thead>
      <tbody>
        <slot />
      </tbody>
    </table>
  </div>
</template>

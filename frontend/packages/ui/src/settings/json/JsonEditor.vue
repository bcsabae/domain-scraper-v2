<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { json } from '@codemirror/lang-json';
import { bracketMatching, defaultHighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { forceLinting, linter, type Diagnostic } from '@codemirror/lint';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap, lineNumbers } from '@codemirror/view';
import type { Json, JsonSchema } from '@crm/core';
import Button from '../../primitives/Button.vue';
import { checkJson, formatJson, type JsonCheck, type JsonProblem } from './jsonCheck';

const props = withDefaults(defineProps<{ schema: JsonSchema; label: string; readonly?: boolean; rows?: number }>(), { readonly: false, rows: 8 });
const model = defineModel<Json | undefined>({ required: true });
const emit = defineEmits<{ problems: [problems: readonly JsonProblem[]] }>();

const host = ref<HTMLElement | null>(null);
const problems = shallowRef<readonly JsonProblem[]>([]);
const parsable = ref(true);
const editable = new Compartment();
let view: EditorView | null = null;
let checked: { text: string; schema: JsonSchema; result: JsonCheck } | null = null;
let lastEmitted = JSON.stringify(model.value);

function check(text: string): JsonCheck {
  if (checked?.text !== text || checked.schema !== props.schema) checked = { text, schema: props.schema, result: checkJson(text, props.schema) };
  return checked.result;
}

function publish(text: string) {
  const result = check(text);
  problems.value = result.problems;
  parsable.value = result.value !== undefined;
  emit('problems', result.problems);
  if (result.value === undefined) return;
  const serialized = JSON.stringify(result.value);
  if (serialized === lastEmitted) return;
  lastEmitted = serialized;
  model.value = result.value;
}

function diagnostics(editor: EditorView): Diagnostic[] {
  return check(editor.state.doc.toString()).problems.map((p) => ({ from: p.from, to: p.to, severity: 'error', message: p.message }));
}

function editableExtensions(readonly: boolean) {
  return [EditorState.readOnly.of(readonly), EditorView.editable.of(!readonly)];
}

function replaceText(text: string) {
  if (!view) return;
  view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: text } });
}

function format() {
  const result = check(view?.state.doc.toString() ?? '');
  if (result.value !== undefined) replaceText(formatJson(result.value));
}

onMounted(() => {
  const text = formatJson(model.value);
  view = new EditorView({
    parent: host.value as HTMLElement,
    state: EditorState.create({
      doc: text,
      extensions: [
        lineNumbers(),
        history(),
        bracketMatching(),
        json(),
        syntaxHighlighting(defaultHighlightStyle),
        keymap.of([...defaultKeymap, ...historyKeymap, indentWithTab]),
        linter(diagnostics, { delay: 250 }),
        editable.of(editableExtensions(props.readonly)),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({ 'aria-label': props.label }),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) publish(update.state.doc.toString());
        }),
        EditorView.theme({
          '&': { fontSize: '13px', minHeight: `${props.rows * 1.5}em` },
          '&.cm-focused': { outline: 'none' },
          '.cm-content': { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace' },
          '.cm-gutters': { backgroundColor: 'transparent', border: 'none' },
        }),
      ],
    }),
  });
  publish(text);
});

onBeforeUnmount(() => {
  emit('problems', []);
  view?.destroy();
  view = null;
});

watch(model, (value) => {
  const serialized = JSON.stringify(value);
  if (serialized === lastEmitted) return;
  lastEmitted = serialized;
  replaceText(formatJson(value));
});

watch(
  () => props.schema,
  () => {
    publish(view?.state.doc.toString() ?? '');
    if (view) forceLinting(view);
  },
);

watch(
  () => props.readonly,
  (readonly) => view?.dispatch({ effects: editable.reconfigure(editableExtensions(readonly)) }),
);
</script>

<template>
  <div class="flex flex-col gap-1">
    <div
      ref="host"
      :class="[
        'overflow-hidden rounded-md border bg-surface focus-within:outline-2 focus-within:outline-primary',
        problems.length ? 'border-danger' : 'border-border',
        readonly ? 'bg-muted' : '',
      ]"
    />
    <div class="flex items-start justify-between gap-3">
      <ul v-if="problems.length" class="flex flex-col gap-0.5 text-xs text-danger" :aria-label="`Problems in ${label}`">
        <li v-for="p in problems" :key="`${p.from}-${p.message}`">Line {{ p.line }}: {{ p.message }}</li>
      </ul>
      <span v-else class="text-xs text-muted-foreground">No problems.</span>
      <Button v-if="!readonly" size="sm" variant="ghost" :disabled="!parsable" @click="format">Format</Button>
    </div>
  </div>
</template>

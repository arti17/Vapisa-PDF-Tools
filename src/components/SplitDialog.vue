<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { everyN, everyPage, parseRanges, type Part } from "../pdf/split";
import { useDocumentStore } from "../stores/document";
import { useSplitStore } from "../stores/split";

const props = defineProps<{ open: boolean }>();
/** `split` carries the parts to write; App.vue asks for the folder and starts the work. */
const emit = defineEmits<{ close: []; split: [parts: Part[]] }>();

const { t } = useI18n();
const store = useDocumentStore();
const split = useSplitStore();
const dialog = ref<HTMLDialogElement>();

type Mode = "single" | "every" | "ranges";
const mode = ref<Mode>("single");
const size = ref<number | "">(2);
const ranges = ref("");

/** What the current choice would write, or why it cannot be used. */
const plan = computed<{ parts: Part[] } | { error: string }>(() => {
  const pageCount = store.pages.length;
  if (mode.value === "single") return { parts: everyPage(pageCount) };

  if (mode.value === "every") {
    // An emptied number field holds "", not a number; everyN refuses NaN.
    const parts = everyN(pageCount, typeof size.value === "number" ? size.value : Number.NaN);
    return parts.length > 0 ? { parts } : { error: t("split.problem.badCount") };
  }

  const result = parseRanges(ranges.value, pageCount);
  if ("parts" in result) return result;
  // The problem's fields (text, page, pageCount) are the message's parameters.
  return { error: t(`split.problem.${result.problem.kind}`, { ...result.problem }) };
});

const writing = computed(() => split.status === "writing");

// A native <dialog> opened with showModal() keeps focus inside itself and
// closes on Escape; the `close` event below reports both that and the button.
watch(
  () => props.open,
  (open) => {
    if (open && !dialog.value?.open) {
      // The result of an earlier split is of no interest any more.
      split.reset();
      dialog.value?.showModal();
    } else if (!open && dialog.value?.open) {
      dialog.value.close();
    }
  },
);

// Changing the choice clears the last result: it described other files.
watch([mode, size, ranges], () => split.reset());

function start(): void {
  if ("parts" in plan.value && !writing.value) emit("split", plan.value.parts);
}

// Esc must not close the dialog while files are being written: the work
// would go on with nothing on screen to show or stop it.
function onCancel(event: Event): void {
  if (writing.value) event.preventDefault();
}
</script>

<template>
  <dialog
    ref="dialog"
    class="split"
    aria-labelledby="split-title"
    @close="emit('close')"
    @cancel="onCancel"
  >
    <h2 id="split-title" class="split__title">{{ t("split.title") }}</h2>

    <!-- novalidate: the browser's own check would refuse to submit while the
         number field holds a bad value, even when another mode is chosen. The
         line under the fields reports problems instead. -->
    <form class="split__form" novalidate @submit.prevent="start">
      <fieldset class="split__modes" :disabled="writing">
        <label class="split__mode">
          <input v-model="mode" type="radio" name="split-mode" value="single" />
          <span>{{ t("split.everyPage") }}</span>
        </label>

        <label class="split__mode">
          <input v-model="mode" type="radio" name="split-mode" value="every" />
          <span>{{ t("split.everyN") }}</span>
          <input
            v-model="size"
            class="split__number"
            type="number"
            min="1"
            step="1"
            :aria-label="t('split.everyNUnit')"
            @focus="mode = 'every'"
          />
          <span>{{ t("split.everyNUnit") }}</span>
        </label>

        <label class="split__mode">
          <input v-model="mode" type="radio" name="split-mode" value="ranges" />
          <span>{{ t("split.ranges") }}</span>
          <input
            v-model="ranges"
            class="split__ranges"
            type="text"
            spellcheck="false"
            autocomplete="off"
            :placeholder="t('split.rangesPlaceholder')"
            :aria-label="t('split.ranges')"
            @focus="mode = 'ranges'"
          />
        </label>
      </fieldset>

      <div class="split__status" aria-live="polite">
        <p v-if="writing" class="split__line">
          {{
            t("split.writing", {
              current: Math.min(split.written + 1, split.total),
              total: split.total,
            })
          }}
        </p>
        <p v-else-if="split.status === 'done'" class="split__line split__line--good">
          {{ t("split.done", { count: split.written }, split.written) }}
        </p>
        <p v-else-if="split.status === 'cancelled'" class="split__line">
          {{ t("split.cancelled", { count: split.written }, split.written) }}
        </p>
        <template v-else-if="split.status === 'failed'">
          <p class="split__line split__line--bad">
            {{
              split.failedProtected
                ? t("split.failedProtected")
                : t("split.failed", { name: split.failedName })
            }}
          </p>
          <p v-if="split.written > 0" class="split__line">
            {{ t("split.failedWritten", { count: split.written }, split.written) }}
          </p>
        </template>
        <p v-else-if="'error' in plan" class="split__line split__line--bad">{{ plan.error }}</p>
        <p v-else class="split__line">
          {{ t("split.summary", { count: plan.parts.length }, plan.parts.length) }}
        </p>
      </div>

      <div class="split__buttons">
        <button v-if="writing" class="split__button" type="button" @click="split.cancel()">
          {{ t("split.stop") }}
        </button>
        <template v-else>
          <button class="split__button" type="button" @click="dialog?.close()">
            {{ t("split.close") }}
          </button>
          <button
            v-if="split.status !== 'done'"
            class="split__button split__button--primary"
            type="submit"
            :disabled="'error' in plan"
          >
            {{ t("split.start") }}
          </button>
        </template>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.split {
  width: 440px;
  max-width: calc(100vw - 32px);
  padding: 24px 28px;
  border: none;
  border-radius: 12px;
  color: #111;
  background: #fff;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.3);
}

.split::backdrop {
  background: rgba(0, 0, 0, 0.35);
}

.split__title {
  margin: 0 0 16px;
  font-size: 18px;
  font-weight: 600;
}

.split__form {
  margin: 0;
}

.split__modes {
  margin: 0;
  padding: 0;
  border: none;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.split__mode {
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 30px;
}

.split__mode input[type="radio"] {
  margin: 0;
  accent-color: #0fbf9c;
}

.split__number,
.split__ranges {
  padding: 5px 8px;
  border: 1px solid #ccc;
  border-radius: 6px;
  font: inherit;
  color: #111;
  background: #fff;
}

.split__number {
  width: 64px;
}

.split__ranges {
  flex: 1;
  min-width: 0;
}

.split__number:focus-visible,
.split__ranges:focus-visible {
  outline: 2px solid #0fbf9c;
  outline-offset: 1px;
}

/* Tall enough for two lines, so the buttons do not jump as the text changes. */
.split__status {
  min-height: 44px;
  margin-top: 16px;
}

.split__line {
  margin: 0 0 4px;
  line-height: 1.4;
  color: #555;
}

.split__line--good {
  color: #0a6e5a;
}

.split__line--bad {
  color: #a11818;
}

.split__buttons {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 12px;
}

.split__button {
  padding: 7px 20px;
  border: 1px solid #ccc;
  border-radius: 6px;
  font: inherit;
  color: #111;
  background: #fff;
  cursor: pointer;
}

.split__button--primary {
  border: none;
  padding: 8px 24px;
  font-weight: 600;
  color: #000;
  background: var(--brand-gradient);
}

.split__button:disabled {
  color: #777;
  background: #e6e6e6;
  cursor: default;
}

.split__button:focus-visible {
  outline: 2px solid #000;
  outline-offset: 2px;
}
</style>

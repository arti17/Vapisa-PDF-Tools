<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import { previewKeyAction, type PreviewAction } from "../composables/previewKeys";
import { isPressable, isTextInput, shortcutLabelKey } from "../composables/shortcuts";
import {
  getCachedThumb,
  pageSizeOf,
  releaseCanvas,
  renderPreview,
  type PreviewRender,
} from "../pdf/render";
import { pageKey, type PageSize } from "../pdf/types";
import {
  clampScale,
  fitScale,
  MAX_SCALE,
  MIN_SCALE,
  renderPixelRatio,
  stepScale,
  wheelScale,
  zoomPercent,
  type ZoomMode,
} from "../pdf/zoom";
import { useDocumentStore } from "../stores/document";
import { useViewStore } from "../stores/view";

// One page shown large, on top of the grid. Which page is in the view store
// (previewKey); this component is mounted only while that is set.

/** Space around the page inside the scroll area, in CSS pixels. */
const PADDING = 16;
/** Largest canvas to draw; beyond it the page is drawn coarser and stretched. */
const MAX_CANVAS_PIXELS = 16_000_000;
/** Zooming redraws only after the scale has been still for this long. */
const REDRAW_DELAY_MS = 120;

const { t } = useI18n();
const store = useDocumentStore();
const view = useViewStore();

const index = computed(() => store.pages.findIndex((page) => pageKey(page) === view.previewKey));
const page = computed(() => store.pages[index.value]);

// The page can disappear under the preview: undo, or another file opened
// from Explorer. There is then nothing to show.
watch(
  index,
  (value) => {
    if (value === -1) view.closePreview();
  },
  { immediate: true },
);

// --- Size and zoom ---

const scroller = ref<HTMLElement>();
const sheet = ref<HTMLElement>();
const canvasHost = ref<HTMLElement>();

/** The shown page in PDF points, rotation applied; null until it is known. */
const pageSize = shallowRef<PageSize | null>(null);
/** Room for the page inside the scroll area. */
const area = ref<PageSize>({ width: 0, height: 0 });

const mode = ref<ZoomMode>("page");
const customScale = ref(1);

/** CSS pixels per PDF point. */
const scale = computed(() => {
  if (mode.value === "custom") return customScale.value;
  return pageSize.value ? fitScale(mode.value, pageSize.value, area.value) : 1;
});

/** Size of the page on screen. Whole pixels, so a fitted page never overflows by a fraction. */
const sheetSize = computed(() =>
  pageSize.value
    ? {
        width: Math.floor(pageSize.value.width * scale.value),
        height: Math.floor(pageSize.value.height * scale.value),
      }
    : null,
);

let resizeObserver: ResizeObserver | null = null;

function measureArea(): void {
  const element = scroller.value;
  if (!element) return;
  area.value = {
    width: element.clientWidth - 2 * PADDING,
    height: element.clientHeight - 2 * PADDING,
  };
}

/**
 * Sets a zoom chosen by the user. The point of the page under `anchor`
 * (window coordinates; the middle of the view if not given) stays where it
 * is, so zooming with the wheel goes towards the pointer.
 */
async function zoomTo(next: number, anchor?: { x: number; y: number }): Promise<void> {
  const box = scroller.value;
  const paper = sheet.value;
  if (!box || !paper) return;

  const viewRect = box.getBoundingClientRect();
  const x = anchor?.x ?? viewRect.left + viewRect.width / 2;
  const y = anchor?.y ?? viewRect.top + viewRect.height / 2;
  const before = paper.getBoundingClientRect();
  const fractionX = before.width > 0 ? (x - before.left) / before.width : 0.5;
  const fractionY = before.height > 0 ? (y - before.top) / before.height : 0.5;

  customScale.value = clampScale(next);
  mode.value = "custom";

  await nextTick();
  const after = paper.getBoundingClientRect();
  box.scrollLeft += after.left + fractionX * after.width - x;
  box.scrollTop += after.top + fractionY * after.height - y;
}

function onWheel(event: WheelEvent): void {
  // A touchpad pinch arrives as a wheel event with ctrlKey set.
  if (!event.ctrlKey && !event.metaKey) return;
  // Without this the webview zooms the whole window instead.
  event.preventDefault();
  void zoomTo(wheelScale(scale.value, event.deltaY), { x: event.clientX, y: event.clientY });
}

// --- Drawing ---

let render: PreviewRender | null = null;
let redrawTimer: ReturnType<typeof setTimeout> | undefined;
/** True once the canvas on screen shows the current page. */
const drawn = ref(false);

/** The thumbnail, stretched, stands in until the page itself is drawn. */
const placeholder = computed(() => (page.value ? getCachedThumb(page.value)?.url : undefined));

function clearCanvas(): void {
  const host = canvasHost.value;
  if (!host) return;
  for (const canvas of host.querySelectorAll("canvas")) releaseCanvas(canvas);
  host.replaceChildren();
  drawn.value = false;
}

function cancelRender(): void {
  clearTimeout(redrawTimer);
  render?.cancel();
  render = null;
}

function draw(): void {
  cancelRender();
  const current = page.value;
  const size = sheetSize.value;
  const source = current && store.sources.get(current.sourceId);
  if (!current || !size || !source) return;

  const ratio = renderPixelRatio(size, window.devicePixelRatio || 1, MAX_CANVAS_PIXELS);
  const started = renderPreview(source, current, scale.value * ratio);
  render = started;
  started.promise
    .then((canvas) => {
      if (!canvas) return;
      // Finished after a newer request was made: not the picture wanted now.
      if (render !== started || !canvasHost.value) return releaseCanvas(canvas);
      clearCanvas();
      canvasHost.value.append(canvas);
      drawn.value = true;
    })
    .catch((error: unknown) => console.error("Failed to render the preview", error));
}

// Another page, or the same page rotated: the old picture is wrong, drop it
// and find out the new size.
watch(
  () => [page.value?.sourceId, page.value?.pageIndex, page.value?.rotation],
  async () => {
    cancelRender();
    clearCanvas();
    const current = page.value;
    const source = current && store.sources.get(current.sourceId);
    if (!current || !source) return;

    // A cached thumbnail already knows the size, which avoids a blank moment.
    const thumb = getCachedThumb(current);
    pageSize.value = thumb ? { width: thumb.width, height: thumb.height } : null;
    if (scroller.value) scroller.value.scrollTop = 0;
    try {
      const size = await pageSizeOf(source, current);
      if (page.value === current) pageSize.value = size;
    } catch (error) {
      console.error("Failed to read the page size", error);
    }
  },
  { immediate: true },
);

// Draw as soon as the size is known; after that, when the size on screen
// changes. Meanwhile the old canvas is stretched by CSS, so zooming responds
// at once and sharpens a moment later.
watch(sheetSize, (size, previous) => {
  if (!size) return;
  const sameSize = size.width === previous?.width && size.height === previous?.height;
  // Nothing to do if that size is on screen already or on its way.
  if (sameSize && (render || drawn.value)) return;
  cancelRender();
  if (drawn.value) redrawTimer = setTimeout(draw, REDRAW_DELAY_MS);
  else draw();
});

// --- Commands ---

function show(target: number): void {
  const next = store.pages[Math.min(Math.max(target, 0), store.pages.length - 1)];
  if (!next || next === page.value) return;
  view.openPreview(pageKey(next));
  // The selection follows the shown page: closing the preview leaves the
  // user at the page they were looking at.
  store.clickPage(pageKey(next));
}

// Rotation applies to the shown page only, whatever was selected before.
function rotate(direction: "left" | "right"): void {
  if (!page.value) return;
  const key = pageKey(page.value);
  if (store.selectedCount !== 1 || !store.isSelected(key)) store.clickPage(key);
  store.rotateSelected(direction);
}

const actions: Record<PreviewAction, () => void> = {
  close: () => view.closePreview(),
  previous: () => show(index.value - 1),
  next: () => show(index.value + 1),
  first: () => show(0),
  last: () => show(store.pages.length - 1),
  zoomIn: () => void zoomTo(stepScale(scale.value, 1)),
  zoomOut: () => void zoomTo(stepScale(scale.value, -1)),
  fitPage: () => (mode.value = "page"),
  rotateLeft: () => rotate("left"),
  rotateRight: () => rotate("right"),
};

// Capture phase: these keys must not also reach the grid's shortcuts (Esc
// would clear the selection, Space would open the preview again).
function onKeydown(event: KeyboardEvent): void {
  if (isTextInput(event.target) || document.querySelector("dialog[open]")) return;
  const action = previewKeyAction(event);
  if (!action) return;
  // Space on a focused button presses that button.
  if (event.code === "Space" && isPressable(event.target)) return;
  event.preventDefault();
  event.stopPropagation();
  actions[action]();
}

/** Keeps the keyboard focus off buttons clicked with the mouse; see Toolbar.vue. */
function keepFocus(event: MouseEvent): void {
  if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
}

function tooltip(label: string, key: Parameters<typeof shortcutLabelKey>[0]): string {
  return t("toolbar.withShortcut", { label, shortcut: t(shortcutLabelKey(key)) });
}

onMounted(() => {
  window.addEventListener("keydown", onKeydown, true);
  // Not passive: the handler cancels the webview's own Ctrl+wheel zoom.
  scroller.value?.addEventListener("wheel", onWheel, { passive: false });
  resizeObserver = new ResizeObserver(measureArea);
  if (scroller.value) resizeObserver.observe(scroller.value);
  measureArea();
  // Takes the focus from whatever had it (the size slider would otherwise
  // move with the arrow keys), and lets the up and down keys scroll the page.
  scroller.value?.focus();
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown, true);
  scroller.value?.removeEventListener("wheel", onWheel);
  resizeObserver?.disconnect();
  cancelRender();
  clearCanvas();
});
</script>

<template>
  <section class="preview" role="region" :aria-label="t('preview.label')" @contextmenu.prevent>
    <header class="preview__bar" @mousedown="keepFocus">
      <div class="preview__group">
        <button
          class="preview__button"
          type="button"
          :disabled="index <= 0"
          :title="tooltip(t('preview.previous'), 'previousPage')"
          :aria-label="t('preview.previous')"
          @click="actions.previous()"
        >
          &lsaquo;
        </button>
        <span class="preview__position">
          {{ t("preview.position", { number: index + 1, count: store.pages.length }) }}
        </span>
        <button
          class="preview__button"
          type="button"
          :disabled="index >= store.pages.length - 1"
          :title="tooltip(t('preview.next'), 'nextPage')"
          :aria-label="t('preview.next')"
          @click="actions.next()"
        >
          &rsaquo;
        </button>
      </div>

      <div class="preview__group">
        <button
          class="preview__button"
          type="button"
          :disabled="scale <= MIN_SCALE"
          :title="tooltip(t('preview.zoomOut'), 'zoomOut')"
          :aria-label="t('preview.zoomOut')"
          @click="actions.zoomOut()"
        >
          &minus;
        </button>
        <span class="preview__zoom">{{ t("preview.zoom", { percent: zoomPercent(scale) }) }}</span>
        <button
          class="preview__button"
          type="button"
          :disabled="scale >= MAX_SCALE"
          :title="tooltip(t('preview.zoomIn'), 'zoomIn')"
          :aria-label="t('preview.zoomIn')"
          @click="actions.zoomIn()"
        >
          +
        </button>
        <button
          class="preview__button"
          :class="{ 'preview__button--on': mode === 'page' }"
          type="button"
          :aria-pressed="mode === 'page'"
          :title="tooltip(t('preview.fitPage'), 'fitPage')"
          @click="mode = 'page'"
        >
          {{ t("preview.fitPage") }}
        </button>
        <button
          class="preview__button"
          :class="{ 'preview__button--on': mode === 'width' }"
          type="button"
          :aria-pressed="mode === 'width'"
          @click="mode = 'width'"
        >
          {{ t("preview.fitWidth") }}
        </button>
      </div>

      <div class="preview__group">
        <button
          class="preview__button"
          type="button"
          :title="tooltip(t('preview.rotateLeft'), 'rotateLeft')"
          @click="rotate('left')"
        >
          {{ t("preview.rotateLeft") }}
        </button>
        <button
          class="preview__button"
          type="button"
          :title="tooltip(t('preview.rotateRight'), 'rotateRight')"
          @click="rotate('right')"
        >
          {{ t("preview.rotateRight") }}
        </button>
      </div>

      <button
        class="preview__button preview__button--last"
        type="button"
        :title="tooltip(t('preview.close'), 'closePreview')"
        @click="view.closePreview()"
      >
        {{ t("preview.close") }}
      </button>
    </header>

    <div ref="scroller" class="preview__scroller" tabindex="-1">
      <div
        v-if="sheetSize"
        ref="sheet"
        class="preview__sheet"
        :style="{ width: `${sheetSize.width}px`, height: `${sheetSize.height}px` }"
      >
        <img
          v-if="placeholder && !drawn"
          class="preview__placeholder"
          :src="placeholder"
          alt=""
          draggable="false"
        />
        <div ref="canvasHost" class="preview__canvas"></div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.preview {
  position: absolute;
  inset: 0;
  z-index: 10;
  display: flex;
  flex-direction: column;
  background: #e4e4e4;
}

.preview__bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 16px;
  padding: 6px 12px;
  background: #fafafa;
  border-bottom: 1px solid #ddd;
}

.preview__group {
  display: flex;
  align-items: center;
  gap: 4px;
}

.preview__button {
  min-width: 30px;
  padding: 4px 10px;
  border: 1px solid #ccc;
  border-radius: 6px;
  font: inherit;
  white-space: nowrap;
  color: #111;
  background: #fff;
  cursor: pointer;
}

.preview__button:hover:not(:disabled) {
  background: #f0f0f0;
}

.preview__button:disabled {
  color: #999;
  border-color: #e2e2e2;
  cursor: default;
}

.preview__button:focus-visible {
  outline: 2px solid #000;
  outline-offset: 2px;
}

/* The fit mode in effect. */
.preview__button--on,
.preview__button--on:hover:not(:disabled) {
  border-color: #0fbf9c;
  background: rgba(49, 254, 211, 0.3);
}

.preview__button--last {
  margin-left: auto;
}

.preview__position {
  min-width: 110px;
  text-align: center;
}

.preview__zoom {
  min-width: 48px;
  text-align: center;
  color: #555;
  font-variant-numeric: tabular-nums;
}

.preview__scroller {
  flex: 1;
  min-height: 0;
  /* flex + auto margins on the sheet: centred when it fits, and scrollable
     to every edge when it does not (plain centring would cut off the left
     and top of a page larger than the view). */
  display: flex;
  padding: 16px;
  overflow: auto;
  /* The scrollbar's space is always reserved. Otherwise "Fit width" can
     flip forever: the scrollbar narrows the view, the page shrinks, the
     scrollbar goes away, the page grows again. */
  scrollbar-gutter: stable;
  outline: none;
}

.preview__sheet {
  position: relative;
  flex-shrink: 0;
  margin: auto;
  background: #fff;
  box-shadow: 0 1px 6px rgba(0, 0, 0, 0.25);
}

.preview__placeholder,
.preview__canvas,
.preview__canvas :deep(canvas) {
  position: absolute;
  inset: 0;
  display: block;
  width: 100%;
  height: 100%;
}
</style>

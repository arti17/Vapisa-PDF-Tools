<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { Thumb } from "../pdf/cache";
import type { TaskHandle } from "../pdf/queue";
import { getCachedThumb, requestThumb } from "../pdf/render";
import type { PageRef, Source } from "../pdf/types";
import { useViewStore } from "../stores/view";
import { visibilityKey } from "./visibility";

const props = defineProps<{
  source: Source;
  page: PageRef;
  /** 1-based position in the document. */
  number: number;
  selected: boolean;
  /** How many pages move when this one is dragged: the selection size, or 1. */
  groupSize: number;
}>();

const emit = defineEmits<{
  select: [event: MouseEvent];
  /** Double click: show the page large. */
  open: [];
  /** Right click: show the page menu at the pointer. */
  menu: [event: MouseEvent];
}>();

// Template note: <figure> must stay the only root node, with no comment next
// to it. vuedraggable finds the dragged page through the component's root
// element, and a sibling comment turns the root into a fragment.
// Its click handler uses .stop because a click that reaches the grid behind
// the thumbnails clears the selection.

const { t } = useI18n();
const view = useViewStore();
const tracker = inject(visibilityKey);

const element = ref<HTMLElement>();
const thumb = shallowRef<Thumb | undefined>(getCachedThumb(props.page));
let visible = false;
let request: TaskHandle<Thumb> | null = null;

// Until the page is rendered its real size is unknown, so the placeholder
// borrows the first page's proportions. Most documents have uniform pages,
// which keeps the grid from jumping while thumbnails load.
const aspectRatio = computed(() => {
  if (thumb.value) return thumb.value.width / thumb.value.height;
  const { width, height } = props.source.firstPageSize;
  return props.page.rotation % 180 === 0 ? width / height : height / width;
});

// A double click with Ctrl or Shift held is two selection clicks, not "open".
function onDoubleClick(event: MouseEvent): void {
  if (event.ctrlKey || event.metaKey || event.shiftKey) return;
  emit("open");
}

function load(): void {
  if (thumb.value || request) return;
  const current = requestThumb(props.source, props.page);
  request = current;
  current.promise
    .then((result) => {
      // Ignore the result if the page changed while it was rendering.
      if (request === current && result) thumb.value = result;
    })
    .catch((error: unknown) => {
      console.error(`Failed to render page ${props.number}`, error);
    })
    .finally(() => {
      if (request === current) request = null;
    });
}

function cancel(): void {
  request?.cancel();
  request = null;
}

onMounted(() => {
  if (!element.value || !tracker) return;
  tracker.observe(element.value, (isVisible) => {
    visible = isVisible;
    if (isVisible) load();
    // Scrolled past before its turn came: give the slot to pages on screen.
    else cancel();
  });
});

onBeforeUnmount(() => {
  if (element.value) tracker?.unobserve(element.value);
  cancel();
});

// The page was rotated, or this component instance was given another page.
watch(
  () => [props.page.sourceId, props.page.pageIndex, props.page.rotation],
  () => {
    cancel();
    thumb.value = getCachedThumb(props.page);
    if (visible) load();
  },
);
</script>

<template>
  <figure
    ref="element"
    class="thumb"
    :class="{ 'thumb--selected': selected }"
    role="option"
    :aria-selected="selected"
    :aria-label="t('page.label', { number })"
    @click.stop="emit('select', $event)"
    @dblclick.stop="onDoubleClick"
    @contextmenu.prevent.stop="emit('menu', $event)"
  >
    <div class="thumb__frame" :style="{ width: `${view.thumbSize}px`, aspectRatio }">
      <img v-if="thumb" class="thumb__image" :src="thumb.url" alt="" draggable="false" />
      <!-- Shown only on the copy that follows the cursor during a drag. -->
      <span v-if="groupSize > 1" class="thumb__drag-count">
        {{ t("page.dragCount", { count: groupSize }) }}
      </span>
    </div>
    <figcaption class="thumb__number">{{ number }}</figcaption>
  </figure>
</template>

<style scoped>
.thumb {
  margin: 0;
  padding: 8px 8px 6px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  border-radius: 8px;
  cursor: default;
}

.thumb__frame {
  position: relative;
  background: #fff;
  border: 1px solid #d0d0d0;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
  overflow: hidden;
}

.thumb__image {
  display: block;
  width: 100%;
  height: 100%;
}

.thumb__number {
  min-width: 20px;
  padding: 1px 8px;
  border-radius: 10px;
  font-size: 12px;
  text-align: center;
  color: #555;
}

.thumb__drag-count {
  display: none;
  position: absolute;
  top: 6px;
  right: 6px;
  padding: 2px 8px;
  border-radius: 10px;
  font-size: 12px;
  font-weight: 600;
  color: #000;
  background: var(--brand-gradient);
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.3);
}

/* The copy that follows the cursor. */
.thumb--dragged {
  opacity: 0.9;
  cursor: grabbing;
}

.thumb--dragged .thumb__drag-count {
  display: block;
}

/* The gap that shows where the page will land. */
.thumb--placeholder {
  opacity: 0.3;
}

.thumb--selected {
  background: rgba(49, 254, 211, 0.22);
}

.thumb--selected .thumb__frame {
  border-color: #0fbf9c;
  outline: 3px solid var(--brand-from);
}

.thumb--selected .thumb__number {
  font-weight: 600;
  color: #000;
  background: var(--brand-gradient);
}
</style>

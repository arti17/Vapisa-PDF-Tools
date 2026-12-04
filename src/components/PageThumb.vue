<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { Thumb } from "../pdf/cache";
import type { TaskHandle } from "../pdf/queue";
import { getCachedThumb, requestThumb, THUMB_WIDTH } from "../pdf/render";
import type { PageRef, Source } from "../pdf/types";
import { visibilityKey } from "./visibility";

const props = defineProps<{
  source: Source;
  page: PageRef;
  /** 1-based position in the document. */
  number: number;
}>();

const { t } = useI18n();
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

// The same component instance can be given another page or rotation.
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
  <figure ref="element" class="thumb" :style="{ width: `${THUMB_WIDTH}px` }">
    <div class="thumb__frame" :style="{ aspectRatio }">
      <img
        v-if="thumb"
        class="thumb__image"
        :src="thumb.url"
        :alt="t('page.label', { number })"
        draggable="false"
      />
    </div>
    <figcaption class="thumb__number">{{ number }}</figcaption>
  </figure>
</template>

<style scoped>
.thumb {
  margin: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
}

.thumb__frame {
  width: 100%;
  background: #fff;
  border: 1px solid #d0d0d0;
  box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
  overflow: hidden;
}

.thumb__image {
  display: block;
  width: 100%;
  height: 100%;
  user-select: none;
}

.thumb__number {
  font-size: 12px;
  color: #555;
}
</style>

<script setup lang="ts">
import { onBeforeUnmount, onMounted, provide, ref } from "vue";
import Draggable from "vuedraggable";
import { isMac } from "../composables/shortcuts";
import { pageKey, type PageRef } from "../pdf/types";
import { useDocumentStore } from "../stores/document";
import PageThumb from "./PageThumb.vue";
import { visibilityKey } from "./visibility";

const store = useDocumentStore();
const scroller = ref<HTMLElement>();

function selectPage(page: PageRef, event: MouseEvent): void {
  store.clickPage(pageKey(page), {
    toggle: isMac ? event.metaKey : event.ctrlKey,
    range: event.shiftKey,
  });
}

// --- Reordering by drag ---

/** True while a page that is part of a multi-page selection is being dragged. */
const draggingGroup = ref(false);

function onDragStart(event: { oldIndex?: number }): void {
  const page = event.oldIndex === undefined ? undefined : store.pages[event.oldIndex];
  if (!page) return;
  // Dragging a page that is not selected selects it, as in Explorer.
  if (!store.isSelected(pageKey(page))) store.clickPage(pageKey(page));
  draggingGroup.value = store.selectedCount > 1;
}

function onDragEnd(): void {
  draggingGroup.value = false;
}

// vuedraggable reports a finished drag as "page X is now at index N". The
// store decides what that means (a lone page, or the whole selection).
function onChange(event: { moved?: { element: PageRef; newIndex: number } }): void {
  if (event.moved) store.movePage(pageKey(event.moved.element), event.moved.newIndex);
}

// --- Lazy thumbnails ---

// Thumbnails register here; see visibility.ts.
const callbacks = new Map<Element, (visible: boolean) => void>();
let observer: IntersectionObserver | null = null;

provide(visibilityKey, {
  observe(element, onChange) {
    callbacks.set(element, onChange);
    observer?.observe(element);
  },
  unobserve(element) {
    callbacks.delete(element);
    observer?.unobserve(element);
  },
});

onMounted(() => {
  observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) callbacks.get(entry.target)?.(entry.isIntersecting);
    },
    // Start rendering a bit before a page scrolls into view.
    { root: scroller.value, rootMargin: "400px 0px" },
  );
  // Child components mount before their parent, so the first thumbnails
  // registered before the observer existed.
  for (const element of callbacks.keys()) observer.observe(element);
});

onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <!-- A click on the empty space between thumbnails clears the selection. -->
  <div ref="scroller" class="grid-scroller" @click="store.clearSelection()">
    <!--
      model-value without v-model: the list is never changed by the component,
      only by the store in onChange.
      force-fallback: drag with mouse events instead of HTML5 drag and drop,
      which Tauri's own file-drop handling blocks inside the window on Windows.
    -->
    <Draggable
      class="grid"
      :class="{ 'grid--dragging-group': draggingGroup }"
      role="listbox"
      aria-multiselectable="true"
      :model-value="store.pages"
      :item-key="pageKey"
      :animation="150"
      :force-fallback="true"
      :fallback-on-body="true"
      :fallback-tolerance="4"
      :scroll-sensitivity="80"
      ghost-class="thumb--placeholder"
      drag-class="thumb--dragged"
      @start="onDragStart"
      @end="onDragEnd"
      @change="onChange"
    >
      <template #item="{ element, index }: { element: PageRef; index: number }">
        <PageThumb
          :source="store.sources.get(element.sourceId)!"
          :page="element"
          :number="index + 1"
          :selected="store.isSelected(pageKey(element))"
          :group-size="store.isSelected(pageKey(element)) ? store.selectedCount : 1"
          @select="selectPage(element, $event)"
        />
      </template>
    </Draggable>
  </div>
</template>

<style scoped>
.grid-scroller {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  /* Shift+click must select pages, not text. */
  user-select: none;
  -webkit-user-select: none;
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 12px 4px;
  padding: 16px;
  justify-items: center;
  align-items: end;
}

/* The rest of a dragged selection stays in place, dimmed, until the drop. */
.grid--dragging-group :deep(.thumb--selected:not(.thumb--placeholder)) {
  opacity: 0.35;
}
</style>

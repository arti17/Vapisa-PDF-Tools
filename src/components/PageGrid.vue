<script setup lang="ts">
import { onBeforeUnmount, onMounted, provide, ref } from "vue";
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
    <div class="grid" role="listbox" aria-multiselectable="true">
      <template v-for="(page, index) in store.pages" :key="pageKey(page)">
        <PageThumb
          v-if="store.sources.get(page.sourceId)"
          :source="store.sources.get(page.sourceId)!"
          :page="page"
          :number="index + 1"
          :selected="store.isSelected(pageKey(page))"
          @select="selectPage(page, $event)"
        />
      </template>
    </div>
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
</style>

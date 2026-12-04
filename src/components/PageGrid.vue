<script setup lang="ts">
import { onBeforeUnmount, onMounted, provide, ref } from "vue";
import { useDocumentStore } from "../stores/document";
import PageThumb from "./PageThumb.vue";
import { visibilityKey } from "./visibility";

const store = useDocumentStore();
const scroller = ref<HTMLElement>();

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
  <div ref="scroller" class="grid-scroller">
    <div class="grid">
      <template v-for="(page, index) in store.pages" :key="`${page.sourceId}:${page.pageIndex}`">
        <PageThumb
          v-if="store.sources.get(page.sourceId)"
          :source="store.sources.get(page.sourceId)!"
          :page="page"
          :number="index + 1"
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
}

.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(180px, 1fr));
  gap: 24px 12px;
  padding: 24px;
  justify-items: center;
  align-items: end;
}
</style>

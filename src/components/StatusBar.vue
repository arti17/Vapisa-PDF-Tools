<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { MAX_THUMB_SIZE, MIN_THUMB_SIZE, THUMB_SIZE_STEP } from "../pdf/thumbSize";
import { useDocumentStore } from "../stores/document";
import { useViewStore } from "../stores/view";

// The strip under the page grid: what is in the document on the left, how
// it is shown on the right, as in Explorer.

const { t } = useI18n();
const store = useDocumentStore();
const view = useViewStore();

function onThumbSizeInput(event: Event): void {
  view.setThumbSize(Number((event.target as HTMLInputElement).value));
}
</script>

<template>
  <footer class="status">
    <span>{{ t("status.pageCount", { count: store.pages.length }, store.pages.length) }}</span>
    <span v-if="store.selectedCount > 0">
      {{ t("status.selected", { count: store.selectedCount }) }}
    </span>
    <input
      class="status__slider"
      type="range"
      :min="MIN_THUMB_SIZE"
      :max="MAX_THUMB_SIZE"
      :step="THUMB_SIZE_STEP"
      :value="view.thumbSize"
      :title="t('status.thumbSize')"
      :aria-label="t('status.thumbSize')"
      @input="onThumbSizeInput"
    />
  </footer>
</template>

<style scoped>
.status {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 16px;
  padding: 4px 12px;
  font-size: 13px;
  color: #555;
  background: #fff;
  border-top: 1px solid #ddd;
}

/* Pushed to the right edge. */
.status__slider {
  width: 130px;
  margin: 0 0 0 auto;
  accent-color: #0fbf9c;
  cursor: pointer;
}
</style>

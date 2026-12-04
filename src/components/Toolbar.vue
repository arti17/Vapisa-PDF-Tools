<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { useDocumentStore } from "../stores/document";

defineEmits<{ open: [] }>();

const { t } = useI18n();
const store = useDocumentStore();
</script>

<template>
  <header class="toolbar">
    <button class="toolbar__open" type="button" @click="$emit('open')">
      {{ t("toolbar.open") }}
    </button>

    <span v-if="store.openingName" class="toolbar__status">
      {{ t("toolbar.opening", { name: store.openingName }) }}
    </span>
    <template v-else-if="store.fileName">
      <span class="toolbar__file" :title="store.filePath ?? undefined">{{ store.fileName }}</span>
      <span class="toolbar__status">
        {{ t("toolbar.pageCount", { count: store.pages.length }, store.pages.length) }}
      </span>
    </template>
  </header>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 8px 12px;
  background: #fff;
  border-bottom: 1px solid #ddd;
}

.toolbar__open {
  padding: 6px 16px;
  border: none;
  border-radius: 6px;
  font: inherit;
  font-weight: 600;
  color: #000;
  background: var(--brand-gradient);
  cursor: pointer;
}

.toolbar__open:hover {
  filter: brightness(0.95);
}

.toolbar__open:focus-visible {
  outline: 2px solid #000;
  outline-offset: 2px;
}

.toolbar__file {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-weight: 600;
}

.toolbar__status {
  flex-shrink: 0;
  color: #555;
}
</style>

<script setup lang="ts">
import { useI18n } from "vue-i18n";
import { shortcutLabelKey, type ShortcutAction } from "../composables/shortcuts";
import { useDocumentStore } from "../stores/document";

defineEmits<{
  open: [];
  addFiles: [];
  save: [];
  saveAs: [];
  extract: [];
  split: [];
  about: [];
}>();

const { t } = useI18n();
const store = useDocumentStore();

/** Tooltip text: the action name followed by its key combination. */
function tooltip(label: string, action: ShortcutAction): string {
  return t("toolbar.withShortcut", { label, shortcut: t(shortcutLabelKey(action)) });
}

// A button clicked with the mouse would keep the keyboard focus, and Space
// would then press it again instead of opening the preview. Tab still
// reaches the buttons.
function keepFocus(event: MouseEvent): void {
  if (event.target instanceof Element && event.target.closest("button")) event.preventDefault();
}
</script>

<template>
  <header class="toolbar" @mousedown="keepFocus">
    <div class="toolbar__group">
      <button
        class="toolbar__button toolbar__button--primary"
        type="button"
        :title="tooltip(t('toolbar.open'), 'open')"
        @click="$emit('open')"
      >
        {{ t("toolbar.open") }}
      </button>
      <button
        class="toolbar__button"
        type="button"
        :title="t('toolbar.addFilesHint')"
        @click="$emit('addFiles')"
      >
        {{ t("toolbar.addFiles") }}
      </button>
      <button
        class="toolbar__button"
        type="button"
        :title="t('toolbar.blankPageHint')"
        @click="store.insertBlankPage()"
      >
        {{ t("toolbar.blankPage") }}
      </button>
      <button
        class="toolbar__button"
        type="button"
        :disabled="!store.canSave"
        :title="tooltip(t('toolbar.save'), 'save')"
        @click="$emit('save')"
      >
        {{ t("toolbar.save") }}
      </button>
      <button
        class="toolbar__button"
        type="button"
        :disabled="!store.canSaveAs"
        :title="tooltip(t('toolbar.saveAs'), 'saveAs')"
        @click="$emit('saveAs')"
      >
        {{ t("toolbar.saveAs") }}
      </button>
    </div>

    <div class="toolbar__group">
      <button
        class="toolbar__button"
        type="button"
        :disabled="!store.canUndo"
        :title="tooltip(t('toolbar.undo'), 'undo')"
        @click="store.undo()"
      >
        {{ t("toolbar.undo") }}
      </button>
      <button
        class="toolbar__button"
        type="button"
        :disabled="!store.canRedo"
        :title="tooltip(t('toolbar.redo'), 'redo')"
        @click="store.redo()"
      >
        {{ t("toolbar.redo") }}
      </button>
    </div>

    <div class="toolbar__group">
      <button
        class="toolbar__button"
        type="button"
        :disabled="store.selectedCount === 0"
        :title="tooltip(t('toolbar.rotateLeft'), 'rotateLeft')"
        @click="store.rotateSelected('left')"
      >
        {{ t("toolbar.rotateLeft") }}
      </button>
      <button
        class="toolbar__button"
        type="button"
        :disabled="store.selectedCount === 0"
        :title="tooltip(t('toolbar.rotateRight'), 'rotateRight')"
        @click="store.rotateSelected('right')"
      >
        {{ t("toolbar.rotateRight") }}
      </button>
      <button
        class="toolbar__button"
        type="button"
        :disabled="store.selectedCount === 0"
        :title="tooltip(t('toolbar.delete'), 'delete')"
        @click="store.deleteSelected()"
      >
        {{ t("toolbar.delete") }}
      </button>
      <button
        class="toolbar__button"
        type="button"
        :disabled="!store.canExtract"
        :title="t('toolbar.extractHint')"
        @click="$emit('extract')"
      >
        {{ t("toolbar.extract") }}
      </button>
      <button
        class="toolbar__button"
        type="button"
        :disabled="!store.canSaveAs"
        :title="t('toolbar.splitHint')"
        @click="$emit('split')"
      >
        {{ t("toolbar.split") }}
      </button>
    </div>

    <span v-if="store.openingName" class="toolbar__status">
      {{ t("toolbar.opening", { name: store.openingName }) }}
    </span>
    <span v-else-if="store.savingName" class="toolbar__status">
      {{ t("toolbar.saving", { name: store.savingName }) }}
    </span>

    <button
      class="toolbar__button toolbar__button--last"
      type="button"
      :title="tooltip(t('toolbar.about'), 'about')"
      @click="$emit('about')"
    >
      {{ t("toolbar.about") }}
    </button>
  </header>
</template>

<style scoped>
.toolbar {
  display: flex;
  /* The buttons do not fit in the narrowest window; they wrap to a second row. */
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 8px 12px;
  background: #fff;
  border-bottom: 1px solid #ddd;
}

.toolbar__group {
  display: flex;
  flex-shrink: 0;
  gap: 4px;
}

.toolbar__button {
  flex-shrink: 0;
  padding: 6px 10px;
  border: 1px solid #ccc;
  border-radius: 6px;
  font: inherit;
  white-space: nowrap;
  color: #111;
  background: #fff;
  cursor: pointer;
}

.toolbar__button:hover:not(:disabled) {
  background: #f0f0f0;
}

.toolbar__button:disabled {
  color: #999;
  border-color: #e2e2e2;
  cursor: default;
}

.toolbar__button:focus-visible {
  outline: 2px solid #000;
  outline-offset: 2px;
}

.toolbar__button--primary {
  padding: 7px 16px;
  border: none;
  font-weight: 600;
  color: #000;
  background: var(--brand-gradient);
}

.toolbar__button--primary:hover:not(:disabled) {
  background: var(--brand-gradient);
  filter: brightness(0.95);
}

.toolbar__status {
  flex-shrink: 0;
  color: #555;
}

/* Pushed to the right edge of the toolbar. */
.toolbar__button--last {
  margin-left: auto;
}
</style>

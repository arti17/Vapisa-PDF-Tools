<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watchEffect } from "vue";
import { useI18n } from "vue-i18n";
import AboutDialog from "./components/AboutDialog.vue";
import DropZone from "./components/DropZone.vue";
import PageGrid from "./components/PageGrid.vue";
import PagePreview from "./components/PagePreview.vue";
import SplitDialog from "./components/SplitDialog.vue";
import StatusBar from "./components/StatusBar.vue";
import Toolbar from "./components/Toolbar.vue";
import UpdateBanner from "./components/UpdateBanner.vue";
import { useFileActions } from "./composables/fileActions";
import { useLaunchFiles } from "./composables/launch";
import { useShortcuts } from "./composables/shortcuts";
import { onCloseRequested, setWindowTitle } from "./ipc";
import { useDocumentStore } from "./stores/document";
import { useUpdateStore } from "./stores/update";
import { useViewStore } from "./stores/view";

const { t } = useI18n();
const store = useDocumentStore();
const view = useViewStore();
const files = useFileActions();
const aboutOpen = ref(false);
const splitOpen = ref(false);
useShortcuts({
  open: files.open,
  save: files.save,
  saveAs: files.saveAs,
  about: () => (aboutOpen.value = true),
});

// Updates: looked for shortly after startup, installed only from a button.
// Installing closes the app, so it asks about unsaved changes first.
const updates = useUpdateStore();
const UPDATE_CHECK_DELAY_MS = 3000;
let updateCheckTimer: ReturnType<typeof setTimeout> | undefined;

function installUpdate(): void {
  void updates.install(files.confirmDiscard);
}

/** The banner lists a few problem files by name and counts the rest. */
const MAX_ERRORS_SHOWN = 4;
useLaunchFiles(files.openLaunch);

// The window title shows the file name, with "*" while there are unsaved changes.
watchEffect(() => {
  const app = t("app.name");
  // A document started with "Add files" has no file name until it is saved.
  const name = store.fileName ?? t("app.untitled");
  const title = store.hasDocument
    ? t("app.windowTitle", { file: `${name}${store.dirty ? "*" : ""}`, app })
    : app;
  setWindowTitle(title).catch((error: unknown) => console.error("Failed to set title", error));
});

// The webview's own right-click menu (Back, Reload, Print) makes no sense in
// an app. It stays in development, where it leads to the inspector.
function blockContextMenu(event: MouseEvent): void {
  event.preventDefault();
}

// Closing the window with unsaved changes asks first.
let stopCloseListener: (() => void) | null = null;
let unmounted = false;

onMounted(async () => {
  // Not in development: there is no published update for a dev build.
  if (!import.meta.env.DEV) {
    window.addEventListener("contextmenu", blockContextMenu);
    updateCheckTimer = setTimeout(
      () => void updates.check({ background: true }),
      UPDATE_CHECK_DELAY_MS,
    );
  }

  const stop = await onCloseRequested(files.confirmDiscard);
  if (unmounted) stop();
  else stopCloseListener = stop;
});

onBeforeUnmount(() => {
  unmounted = true;
  window.removeEventListener("contextmenu", blockContextMenu);
  clearTimeout(updateCheckTimer);
  stopCloseListener?.();
});
</script>

<template>
  <div class="app">
    <Toolbar
      @open="files.open()"
      @add-files="files.addFiles()"
      @save="files.save()"
      @save-as="files.saveAs()"
      @extract="files.extract()"
      @split="splitOpen = true"
      @about="aboutOpen = true"
    />

    <UpdateBanner @install="installUpdate" />

    <div v-if="store.errors.length > 0" class="app__error" role="alert">
      <ul class="app__error-list">
        <li v-for="(error, index) in store.errors.slice(0, MAX_ERRORS_SHOWN)" :key="index">
          {{ t(error.key, "name" in error ? { name: error.name } : {}) }}
        </li>
        <li v-if="store.errors.length > MAX_ERRORS_SHOWN">
          {{ t("errors.more", store.errors.length - MAX_ERRORS_SHOWN) }}
        </li>
      </ul>
      <button class="app__error-dismiss" type="button" @click="store.clearErrors()">
        {{ t("errors.dismiss") }}
      </button>
    </div>

    <div v-if="store.pages.length > 0" class="app__pages">
      <PageGrid @extract="files.extract()" @add-files="files.addFiles()" />
      <StatusBar />
      <PagePreview v-if="view.previewKey !== null" />
    </div>
    <main v-else-if="store.hasDocument" class="app__empty">
      <h1 class="app__empty-title">{{ t("empty.noPages") }}</h1>
      <p class="app__empty-hint">{{ t("empty.noPagesHint") }}</p>
      <button class="app__empty-undo" type="button" @click="store.undo()">
        {{ t("toolbar.undo") }}
      </button>
    </main>
    <main v-else class="app__empty">
      <h1 class="app__empty-title">{{ t("empty.title") }}</h1>
      <p class="app__empty-hint">{{ t("empty.hint") }}</p>
    </main>

    <DropZone @drop="files.openDropped($event)" />
    <SplitDialog :open="splitOpen" @close="splitOpen = false" @split="files.split($event)" />
    <AboutDialog :open="aboutOpen" @close="aboutOpen = false" @install="installUpdate" />
  </div>
</template>

<style>
:root {
  /* Brand gradient, left to right. */
  --brand-from: #31fed3;
  --brand-to: #80ff8e;
  --brand-gradient: linear-gradient(90deg, var(--brand-from), var(--brand-to));

  font-family: "Segoe UI", system-ui, sans-serif;
  font-size: 14px;
  color: #111;
  background-color: #f0f0f0;
}

html,
body,
#app {
  height: 100%;
  margin: 0;
}
</style>

<style scoped>
.app {
  height: 100%;
  display: flex;
  flex-direction: column;
}

/* The grid with its status bar, and the large preview that covers both. */
.app__pages {
  position: relative;
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.app__error {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  color: #7a1010;
  background: #fde8e8;
  border-bottom: 1px solid #f3bcbc;
}

.app__error-list {
  margin: 0;
  padding: 0;
  list-style: none;
}

.app__error-dismiss {
  flex-shrink: 0;
  align-self: flex-start;
  padding: 2px 10px;
  border: 1px solid currentColor;
  border-radius: 4px;
  font: inherit;
  color: inherit;
  background: transparent;
  cursor: pointer;
}

.app__empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.app__empty-title {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
}

.app__empty-hint {
  margin: 0;
  color: #555;
}

.app__empty-undo {
  margin-top: 8px;
  padding: 6px 16px;
  border: 1px solid #ccc;
  border-radius: 6px;
  font: inherit;
  color: #111;
  background: #fff;
  cursor: pointer;
}
</style>

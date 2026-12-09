<script setup lang="ts">
import { nextTick, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { shortcutLabelKey, type ShortcutAction } from "../composables/shortcuts";
import { useDocumentStore } from "../stores/document";
import { menuPosition } from "./menuPosition";

/** The menu acts on the selection; PageGrid selects the clicked page before opening it. */
const props = defineProps<{
  /** Where the right click happened, in window coordinates. */
  x: number;
  y: number;
}>();

type Command =
  "preview" | "rotateLeft" | "rotateRight" | "extract" | "addFiles" | "insertBlank" | "delete";

const emit = defineEmits<{
  close: [];
  preview: [];
  rotateLeft: [];
  rotateRight: [];
  extract: [];
  addFiles: [];
  insertBlank: [];
  delete: [];
}>();

const { t } = useI18n();
const store = useDocumentStore();

interface Item {
  command: Command;
  label: string;
  /** The key combination shown on the right, if the command has one. */
  shortcut?: ShortcutAction;
  disabled?: boolean;
  /** Starts a new group: a line is drawn above the item. */
  separated?: boolean;
}

const items: Item[] = [
  { command: "preview", label: "menu.preview", shortcut: "preview" },
  { command: "rotateLeft", label: "menu.rotateLeft", shortcut: "rotateLeft", separated: true },
  { command: "rotateRight", label: "menu.rotateRight", shortcut: "rotateRight" },
  { command: "extract", label: "menu.extract", disabled: !store.canExtract, separated: true },
  { command: "addFiles", label: "menu.addFilesAfter" },
  { command: "insertBlank", label: "menu.insertBlank" },
  { command: "delete", label: "menu.delete", shortcut: "delete", separated: true },
];

const menu = ref<HTMLElement>();
// Off screen until it has been measured, so it does not flash at the pointer
// and then jump when it has to open on the other side.
const position = ref({ x: -9999, y: -9999 });

function run(command: Command): void {
  // Closed first: the command may open a dialog or the preview.
  emit("close");
  // One call per command: emit() is typed per event name.
  switch (command) {
    case "preview":
      return emit("preview");
    case "rotateLeft":
      return emit("rotateLeft");
    case "rotateRight":
      return emit("rotateRight");
    case "extract":
      return emit("extract");
    case "addFiles":
      return emit("addFiles");
    case "insertBlank":
      return emit("insertBlank");
    case "delete":
      return emit("delete");
  }
}

function buttons(): HTMLButtonElement[] {
  return Array.from(menu.value?.querySelectorAll<HTMLButtonElement>("button:enabled") ?? []);
}

function focusItem(step: 1 | -1 | "first" | "last"): void {
  const list = buttons();
  if (list.length === 0) return;
  const current = list.indexOf(document.activeElement as HTMLButtonElement);
  const index =
    step === "first"
      ? 0
      : step === "last"
        ? list.length - 1
        : (current + step + list.length) % list.length;
  list[index].focus();
}

// While the menu is open every key belongs to it. Listening in the capture
// phase and stopping the event keeps Delete, Ctrl+A and the rest from
// reaching the document behind the menu.
function onKeydown(event: KeyboardEvent): void {
  event.stopPropagation();
  switch (event.key) {
    case "Escape":
    case "Tab":
      event.preventDefault();
      emit("close");
      break;
    case "ArrowDown":
      event.preventDefault();
      focusItem(1);
      break;
    case "ArrowUp":
      event.preventDefault();
      focusItem(-1);
      break;
    case "Home":
      event.preventDefault();
      focusItem("first");
      break;
    case "End":
      event.preventDefault();
      focusItem("last");
      break;
    case "Enter":
    case " ":
      // Left to the focused button.
      break;
    default:
      event.preventDefault();
  }
}

/** A press anywhere outside the menu closes it; so does anything that moves the page under it. */
function onPointerDown(event: PointerEvent): void {
  if (!(event.target instanceof Node) || !menu.value?.contains(event.target)) emit("close");
}

function close(): void {
  emit("close");
}

onMounted(async () => {
  window.addEventListener("keydown", onKeydown, true);
  window.addEventListener("pointerdown", onPointerDown, true);
  window.addEventListener("wheel", close, { capture: true, passive: true });
  window.addEventListener("scroll", close, true);
  window.addEventListener("resize", close);
  window.addEventListener("blur", close);

  await nextTick();
  if (!menu.value) return;
  const { width, height } = menu.value.getBoundingClientRect();
  position.value = menuPosition(
    { x: props.x, y: props.y },
    { width, height },
    { width: window.innerWidth, height: window.innerHeight },
  );
  focusItem("first");
});

onBeforeUnmount(() => {
  window.removeEventListener("keydown", onKeydown, true);
  window.removeEventListener("pointerdown", onPointerDown, true);
  window.removeEventListener("wheel", close, true);
  window.removeEventListener("scroll", close, true);
  window.removeEventListener("resize", close);
  window.removeEventListener("blur", close);
});
</script>

<template>
  <!-- On <body>: inside the grid a click on the menu would also reach the
       grid, which clears the selection. -->
  <Teleport to="body">
    <div
      ref="menu"
      class="menu"
      role="menu"
      :aria-label="t('menu.label')"
      :style="{ left: `${position.x}px`, top: `${position.y}px` }"
      @contextmenu.prevent
    >
      <button
        v-for="item in items"
        :key="item.command"
        class="menu__item"
        :class="{ 'menu__item--separated': item.separated }"
        type="button"
        role="menuitem"
        :disabled="item.disabled"
        @click="run(item.command)"
        @mouseenter="($event.currentTarget as HTMLElement).focus()"
      >
        <span>{{ t(item.label) }}</span>
        <span v-if="item.shortcut" class="menu__shortcut">
          {{ t(shortcutLabelKey(item.shortcut)) }}
        </span>
      </button>
    </div>
  </Teleport>
</template>

<style scoped>
.menu {
  position: fixed;
  z-index: 30;
  min-width: 210px;
  padding: 4px;
  display: flex;
  flex-direction: column;
  border: 1px solid #ccc;
  border-radius: 8px;
  background: #fff;
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.18);
  user-select: none;
  -webkit-user-select: none;
}

.menu__item {
  display: flex;
  justify-content: space-between;
  gap: 24px;
  padding: 6px 10px;
  border: none;
  border-radius: 5px;
  font: inherit;
  text-align: left;
  white-space: nowrap;
  color: #111;
  background: transparent;
  cursor: default;
}

/* The pointer moves the focus, so one style covers mouse and keyboard. */
.menu__item:focus {
  outline: none;
  background: rgba(49, 254, 211, 0.3);
}

.menu__item:disabled {
  color: #999;
}

.menu__item--separated {
  margin-top: 9px;
}

.menu__item--separated::before {
  content: "";
  position: absolute;
  left: 4px;
  right: 4px;
  margin-top: -11px;
  border-top: 1px solid #e2e2e2;
}

.menu__shortcut {
  color: #777;
}
</style>

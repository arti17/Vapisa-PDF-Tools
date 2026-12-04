<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { onFileDrop } from "../ipc";

const emit = defineEmits<{ drop: [paths: string[]] }>();

const { t } = useI18n();
const hovering = ref(false);

let stopListening: (() => void) | null = null;
let unmounted = false;

onMounted(async () => {
  const stop = await onFileDrop((event) => {
    hovering.value = event.type === "hover";
    if (event.type === "drop") emit("drop", event.paths);
  });
  // The component may have been unmounted while the listener was registering.
  if (unmounted) stop();
  else stopListening = stop;
});

onBeforeUnmount(() => {
  unmounted = true;
  stopListening?.();
});
</script>

<template>
  <div v-if="hovering" class="drop-zone">
    <p class="drop-zone__hint">{{ t("drop.hint") }}</p>
  </div>
</template>

<style scoped>
.drop-zone {
  position: fixed;
  inset: 0;
  z-index: 10;
  display: flex;
  align-items: center;
  justify-content: center;
  background: rgba(255, 255, 255, 0.85);
  border: 3px dashed var(--brand-from);
  /* The overlay is only a hint; it must not swallow the drop itself. */
  pointer-events: none;
}

.drop-zone__hint {
  margin: 0;
  padding: 10px 24px;
  border-radius: 8px;
  font-size: 18px;
  font-weight: 600;
  color: #000;
  background: var(--brand-gradient);
}
</style>

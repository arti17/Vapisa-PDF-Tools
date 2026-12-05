<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { useUpdateStore } from "../stores/update";

defineEmits<{ install: [] }>();

const { t } = useI18n();
const updates = useUpdateStore();

const visible = computed(
  () =>
    updates.status === "downloading" ||
    ((updates.status === "available" || updates.status === "installFailed") && !updates.dismissed),
);

const downloadText = computed(() =>
  updates.progress === null
    ? t("update.downloading")
    : t("update.downloadingPercent", { percent: Math.round(updates.progress * 100) }),
);
</script>

<template>
  <div v-if="visible" class="update" role="status">
    <template v-if="updates.status === 'downloading'">
      <span>{{ downloadText }}</span>
    </template>
    <template v-else>
      <span v-if="updates.status === 'available'">
        {{ t("update.available", { version: updates.version }) }}
      </span>
      <span v-else>{{ t("update.installFailed") }}</span>

      <div class="update__actions">
        <button
          class="update__button update__button--primary"
          type="button"
          @click="$emit('install')"
        >
          {{ updates.status === "available" ? t("update.install") : t("update.retry") }}
        </button>
        <button class="update__button" type="button" @click="updates.dismiss()">
          {{ t("update.later") }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped>
.update {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 8px 12px;
  color: #000;
  background: var(--brand-gradient);
}

.update__actions {
  display: flex;
  flex-shrink: 0;
  gap: 6px;
}

.update__button {
  padding: 4px 12px;
  border: 1px solid rgba(0, 0, 0, 0.45);
  border-radius: 6px;
  font: inherit;
  color: #000;
  background: transparent;
  cursor: pointer;
}

.update__button--primary {
  font-weight: 600;
  border-color: #fff;
  background: #fff;
}

.update__button:focus-visible {
  outline: 2px solid #000;
  outline-offset: 2px;
}
</style>

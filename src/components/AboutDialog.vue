<script setup lang="ts">
import { onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import logoUrl from "../../assets/vapisa-logo.png";
import { appVersion } from "../ipc";
import { useUpdateStore } from "../stores/update";

const props = defineProps<{ open: boolean }>();
const emit = defineEmits<{ close: []; install: [] }>();

const { t } = useI18n();
const updates = useUpdateStore();
const dialog = ref<HTMLDialogElement>();
const version = ref("");

onMounted(async () => {
  try {
    version.value = await appVersion();
  } catch (error) {
    console.error("Failed to read the app version", error);
  }
});

// A native <dialog> opened with showModal() keeps focus inside itself and
// closes on Escape; the `close` event below reports both that and the button.
watch(
  () => props.open,
  (open) => {
    if (open && !dialog.value?.open) dialog.value?.showModal();
    else if (!open && dialog.value?.open) dialog.value.close();
  },
);
</script>

<template>
  <dialog ref="dialog" class="about" aria-labelledby="about-title" @close="emit('close')">
    <img class="about__logo" :src="logoUrl" alt="" />
    <h2 id="about-title" class="about__name">{{ t("app.name") }}</h2>
    <p v-if="version" class="about__version">{{ t("about.version", { version }) }}</p>

    <p class="about__text">{{ t("about.description") }}</p>
    <p class="about__text">{{ t("about.privacy") }}</p>
    <p class="about__text about__text--note">{{ t("about.limits") }}</p>
    <p class="about__credits">{{ t("about.credits") }}</p>

    <div class="about__update" aria-live="polite">
      <p v-if="updates.status === 'checking'" class="about__update-text">
        {{ t("about.checking") }}
      </p>
      <p v-else-if="updates.status === 'upToDate'" class="about__update-text">
        {{ t("about.upToDate") }}
      </p>
      <p v-else-if="updates.status === 'checkFailed'" class="about__update-text">
        {{ t("about.checkFailed") }}
      </p>
      <p v-else-if="updates.status === 'installFailed'" class="about__update-text">
        {{ t("update.installFailed") }}
      </p>
      <p v-else-if="updates.status === 'downloading'" class="about__update-text">
        {{ t("update.downloading") }}
      </p>
      <template v-else-if="updates.status === 'available'">
        <p class="about__update-text">{{ t("update.available", { version: updates.version }) }}</p>
        <button class="about__link" type="button" @click="emit('install')">
          {{ t("update.install") }}
        </button>
      </template>

      <button
        v-if="updates.status !== 'available' && updates.status !== 'downloading'"
        class="about__link"
        type="button"
        :disabled="updates.status === 'checking'"
        @click="updates.check()"
      >
        {{ t("about.checkUpdates") }}
      </button>
    </div>

    <button class="about__close" type="button" autofocus @click="dialog?.close()">
      {{ t("about.close") }}
    </button>
  </dialog>
</template>

<style scoped>
.about {
  width: 400px;
  max-width: calc(100vw - 32px);
  padding: 24px 28px;
  border: none;
  border-radius: 12px;
  text-align: center;
  color: #111;
  background: #fff;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.3);
}

.about::backdrop {
  background: rgba(0, 0, 0, 0.35);
}

/* The logo file is square with wide empty margins around the mark. */
.about__logo {
  display: block;
  width: 200px;
  height: 120px;
  margin: 0 auto;
  object-fit: cover;
}

.about__name {
  margin: 0;
  font-size: 20px;
  font-weight: 600;
}

.about__version {
  margin: 4px 0 0;
  color: #555;
}

.about__text {
  margin: 14px 0 0;
  line-height: 1.45;
  text-align: left;
}

.about__text--note {
  padding: 10px 12px;
  border-radius: 8px;
  background: #f3f3f3;
}

.about__credits {
  margin: 14px 0 0;
  font-size: 12px;
  color: #666;
}

.about__update {
  margin-top: 14px;
  min-height: 44px;
}

.about__update-text {
  margin: 0 0 4px;
  color: #333;
}

.about__link {
  padding: 4px 12px;
  border: 1px solid #ccc;
  border-radius: 6px;
  font: inherit;
  color: #111;
  background: #fff;
  cursor: pointer;
}

.about__link:disabled {
  color: #999;
  cursor: default;
}

.about__close {
  margin-top: 18px;
  padding: 7px 28px;
  border: none;
  border-radius: 6px;
  font: inherit;
  font-weight: 600;
  color: #000;
  background: var(--brand-gradient);
  cursor: pointer;
}

.about__close:focus-visible {
  outline: 2px solid #000;
  outline-offset: 2px;
}
</style>

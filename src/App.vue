<script setup lang="ts">
import { useI18n } from "vue-i18n";

const { t } = useI18n();
</script>

<template>
  <main class="app">
    <h1 class="app__name">{{ t("app.name") }}</h1>
    <p class="app__tagline">{{ t("app.tagline") }}</p>
  </main>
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
  background-color: #f5f5f5;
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
  align-items: center;
  justify-content: center;
  gap: 8px;
}

.app__name {
  margin: 0;
  padding: 8px 20px;
  border-radius: 8px;
  font-size: 24px;
  font-weight: 600;
  color: #000;
  background: var(--brand-gradient);
}

.app__tagline {
  margin: 0;
  color: #555;
}
</style>

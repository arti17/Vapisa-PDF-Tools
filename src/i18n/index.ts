import { createI18n } from "vue-i18n";
import en from "./en.json";

// All UI strings live in the locale files. English is the only language for
// now; adding another one means adding a JSON file and registering it here.
export const i18n = createI18n({
  legacy: false,
  locale: "en",
  fallbackLocale: "en",
  messages: { en },
});

import { defineStore } from "pinia";
import { ref } from "vue";
import { clampThumbSize, DEFAULT_THUMB_SIZE } from "../pdf/thumbSize";

const THUMB_SIZE_KEY = "vapisa.thumbSize";

// Storage can be unavailable (blocked, or full); the app then simply does
// not remember the setting.
function readStoredThumbSize(): number {
  try {
    const stored = localStorage.getItem(THUMB_SIZE_KEY);
    return stored === null ? DEFAULT_THUMB_SIZE : clampThumbSize(stored);
  } catch {
    return DEFAULT_THUMB_SIZE;
  }
}

/** How the document is shown; nothing here is part of the document itself. */
export const useViewStore = defineStore("view", () => {
  /** Thumbnail width in CSS pixels; kept between runs. */
  const thumbSize = ref(readStoredThumbSize());

  function setThumbSize(value: number): void {
    thumbSize.value = clampThumbSize(value);
    try {
      localStorage.setItem(THUMB_SIZE_KEY, String(thumbSize.value));
    } catch {
      // See readStoredThumbSize.
    }
  }

  /** pageKey of the page shown in the large preview, or null when it is closed. */
  const previewKey = ref<string | null>(null);

  function openPreview(key: string): void {
    previewKey.value = key;
  }

  function closePreview(): void {
    previewKey.value = null;
  }

  return { thumbSize, setThumbSize, previewKey, openPreview, closePreview };
});

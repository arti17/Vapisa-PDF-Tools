import { mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { describe, expect, it, vi } from "vitest";
import App from "./App.vue";
import { i18n } from "./i18n";
import { setWindowTitle } from "./ipc";
import en from "./i18n/en.json";

// Neither Tauri nor pdf.js is available in jsdom.
vi.mock("./ipc", () => ({
  appVersion: vi.fn(async () => "1.2.3"),
  checkForUpdate: vi.fn(async () => null),
  restartApp: vi.fn(),
  readFile: vi.fn(),
  writeFile: vi.fn(),
  pickPdfFile: vi.fn(),
  pickFilesToAdd: vi.fn(),
  pickSavePath: vi.fn(),
  askUnsavedChanges: vi.fn(),
  pickFolder: vi.fn(),
  existingFiles: vi.fn(async () => []),
  askReplaceFiles: vi.fn(),
  setWindowTitle: vi.fn(async () => {}),
  onCloseRequested: vi.fn(async () => () => {}),
  onFileDrop: vi.fn(async () => () => {}),
  startupFiles: vi.fn(async () => []),
  onFilesOpened: vi.fn(async () => () => {}),
}));
vi.mock("./pdf/render", () => ({
  loadPdf: vi.fn(),
  releaseSource: vi.fn(),
  getCachedThumb: vi.fn(),
  requestThumb: vi.fn(),
  pageSizeOf: vi.fn(),
  renderPreview: vi.fn(),
  releaseCanvas: vi.fn(),
}));

describe("App", () => {
  it("shows the Open button and the empty state when no document is open", () => {
    const wrapper = mount(App, { global: { plugins: [createPinia(), i18n] } });

    expect(wrapper.find("button").text()).toBe(en.toolbar.open);
    expect(wrapper.find("h1").text()).toBe(en.empty.title);
    expect(setWindowTitle).toHaveBeenLastCalledWith(en.app.name);
  });
});

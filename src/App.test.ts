import { mount } from "@vue/test-utils";
import { createPinia } from "pinia";
import { describe, expect, it } from "vitest";
import App from "./App.vue";
import { i18n } from "./i18n";
import en from "./i18n/en.json";

describe("App", () => {
  it("renders the app name from the i18n messages", () => {
    const wrapper = mount(App, { global: { plugins: [createPinia(), i18n] } });

    expect(wrapper.find("h1").text()).toBe(en.app.name);
  });
});

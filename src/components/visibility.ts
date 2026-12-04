import type { InjectionKey } from "vue";

/**
 * PageGrid owns one IntersectionObserver for all thumbnails and hands it to
 * them through provide/inject: one observer for 300 elements is cheaper than
 * 300 observers, and it needs the grid's scroll container as its root.
 */
export interface VisibilityTracker {
  observe(element: Element, onChange: (visible: boolean) => void): void;
  unobserve(element: Element): void;
}

export const visibilityKey: InjectionKey<VisibilityTracker> = Symbol("visibility");

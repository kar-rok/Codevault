import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, expect } from "vitest";
import * as axeMatchers from "vitest-axe/matchers";

afterEach(cleanup);

// jsdom lacks ResizeObserver.
globalThis.ResizeObserver ??= class {
	observe() {}
	unobserve() {}
	disconnect() {}
};

// jsdom lacks modal dialogs: open/close by the attribute, like a browser.
// Node-environment test files have no DOM at all.
if (typeof HTMLDialogElement !== "undefined") {
	HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
		this.open = true;
	};
	HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
		this.open = false;
		this.dispatchEvent(new Event("close"));
	};
}

// axe's toHaveNoViolations, for DOM tests only (see test/axe.ts).
if (typeof document !== "undefined") expect.extend(axeMatchers);

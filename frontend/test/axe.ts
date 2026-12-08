import { expect } from "vitest";
import { type AxeMatchers, axe } from "vitest-axe";

declare module "vitest" {
	// Type parameters must match vitest's own declaration.
	interface Assertion<R, T> extends AxeMatchers {}
}

/**
 * Runs axe on rendered output. jsdom has no layout or computed colours, so a
 * rule it cannot evaluate (e.g. color-contrast) may be disabled for one run,
 * with a comment; Lighthouse checks contrast in a real browser.
 */
export async function expectNoAxeViolations(
	container: Element,
	opts: { disable?: string[] } = {},
) {
	const rules = Object.fromEntries(
		(opts.disable ?? []).map((id) => [id, { enabled: false }]),
	);
	const results = await axe(container, { rules });
	expect(results).toHaveNoViolations();
}

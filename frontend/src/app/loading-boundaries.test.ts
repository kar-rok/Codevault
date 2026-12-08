// @vitest-environment node
import { existsSync, readdirSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import {
	AccountShellSkeleton,
	CartSkeleton,
	CompleteSkeleton,
	GenericSkeleton,
	GridSkeleton,
	LandingSkeleton,
	PaymentSkeleton,
	ProductSkeleton,
} from "@/components/skeletons/PageSkeletons";
import { skeletonFor } from "@/components/skeletons/RouteSkeleton";

const LANG = join(import.meta.dirname, "[lang]");

// A loading.tsx starts the response (200) before the page runs, so a page
// that redirects, 404s or fails would lose its status code
// (scripts/check-status.sh). Only routes whose status is settled above the
// boundary get one; the rest get the navigation skeleton (SiteShell).
const OWN_LOADING = ["account", "account/orders/[orderId]", "checkout/(cart)"];

function pages(dir: string): string[] {
	return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) return pages(path);
		return entry.name === "page.tsx" ? [path] : [];
	});
}

function loadingAbove(page: string): string | null {
	for (let dir = dirname(page); dir.startsWith(LANG); dir = dirname(dir)) {
		if (existsSync(join(dir, "loading.tsx"))) return relative(LANG, dir);
	}
	return null;
}

describe("routes have loading boundaries", () => {
	it.each(OWN_LOADING)("%s has its own loading.tsx", (group) => {
		expect(existsSync(join(LANG, group, "loading.tsx"))).toBe(true);
	});

	it("no other page sits under a loading.tsx", () => {
		const under = pages(LANG)
			.map((page) => [relative(LANG, page), loadingAbove(page)] as const)
			.filter(
				([page, loading]) =>
					loading !== null && !OWN_LOADING.some((g) => page.startsWith(g)),
			);
		expect(under).toEqual([]);
	});

	it.each([
		["/en", LandingSkeleton],
		["/en/elden-ring-pc-steam-key-global", ProductSkeleton],
		["/en/store/games", GridSkeleton],
		["/en/all", GridSkeleton],
		["/en/account/orders", AccountShellSkeleton],
		["/en/checkout", CartSkeleton],
		["/en/checkout/payment", PaymentSkeleton],
		["/en/checkout/complete/o-abc", CompleteSkeleton],
		["/en/login", GenericSkeleton],
		["/en/keys/abc", GenericSkeleton],
	])("navigating to %s shows its skeleton", (path, skeleton) => {
		expect(skeletonFor(path, "en")).toBe(skeleton);
	});
});

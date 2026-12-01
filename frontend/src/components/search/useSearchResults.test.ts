import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ProductView } from "@/lib/catalog/types";
import { useSearchResults } from "./useSearchResults";

function product(name: string): ProductView {
	return {
		slug: name.toLowerCase().replaceAll(" ", "-"),
		name,
		type: "digital_key",
		platform: "steam",
		imageUrl: null,
		original: "€10.00",
		final: "€10.00",
		discountPercent: 0,
		regionLabel: "Global",
		compatible: true,
	};
}

// Each fetch call waits until the test settles it, like a slow network.
type Pending = {
	url: string;
	signal: AbortSignal;
	resolve: (results: ProductView[]) => void;
	fail: (status: number) => void;
};
let calls: Pending[];

beforeEach(() => {
	vi.useFakeTimers();
	calls = [];
	vi.stubGlobal(
		"fetch",
		vi.fn(
			(url: string, init: RequestInit) =>
				new Promise<Response>((res) => {
					calls.push({
						url,
						signal: init.signal as AbortSignal,
						resolve: (results) => res(Response.json({ results })),
						fail: (status) => res(Response.json({ error: "x" }, { status })),
					});
				}),
		),
	);
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

const hook = (query: string) =>
	renderHook(({ q }) => useSearchResults(q, "en"), {
		initialProps: { q: query },
	});

async function settle(call: Pending, results: ProductView[]) {
	await act(async () => call.resolve(results));
}

describe("useSearchResults", () => {
	it("stays idle under 3 characters", async () => {
		const { result } = hook("  el ");
		await act(async () => vi.advanceTimersByTime(1000));
		expect(calls).toHaveLength(0);
		expect(result.current).toEqual({ status: "idle", results: [] });
	});

	it("fetches once, 300 ms after the last keystroke", async () => {
		const { rerender } = hook("eld");
		await act(async () => vi.advanceTimersByTime(100));
		rerender({ q: "eldn" });
		await act(async () => vi.advanceTimersByTime(100));
		rerender({ q: "eldn r" });
		await act(async () => vi.advanceTimersByTime(299));
		expect(calls).toHaveLength(0);
		await act(async () => vi.advanceTimersByTime(1));
		expect(calls).toHaveLength(1);
		expect(calls[0].url).toBe("/api/search?text=eldn%20r&lang=en");
	});

	it("shows results when the response arrives", async () => {
		const { result } = hook("elden");
		await act(async () => vi.advanceTimersByTime(300));
		expect(result.current.status).toBe("loading");
		await settle(calls[0], [product("Elden Ring")]);
		expect(result.current.status).toBe("done");
		expect(result.current.results.map((p) => p.name)).toEqual(["Elden Ring"]);
	});

	it("aborts the older request when a newer one starts", async () => {
		const { rerender } = hook("eld");
		await act(async () => vi.advanceTimersByTime(300));
		rerender({ q: "elden" });
		await act(async () => vi.advanceTimersByTime(300));
		expect(calls).toHaveLength(2);
		expect(calls[0].signal.aborted).toBe(true);
		expect(calls[1].signal.aborted).toBe(false);
	});

	it("ignores an older response that arrives after a newer one", async () => {
		const { result, rerender } = hook("eld");
		await act(async () => vi.advanceTimersByTime(300));
		rerender({ q: "hollow" });
		await act(async () => vi.advanceTimersByTime(300));
		await settle(calls[1], [product("Hollow Knight")]);
		await settle(calls[0], [product("Elden Ring")]);
		expect(result.current.results.map((p) => p.name)).toEqual([
			"Hollow Knight",
		]);
	});

	it("drops results when the query gets short again", async () => {
		const { result, rerender } = hook("elden");
		await act(async () => vi.advanceTimersByTime(300));
		await settle(calls[0], [product("Elden Ring")]);
		rerender({ q: "el" });
		expect(result.current).toEqual({ status: "idle", results: [] });
	});

	it("reports a failed request", async () => {
		const { result } = hook("elden");
		await act(async () => vi.advanceTimersByTime(300));
		await act(async () => calls[0].fail(502));
		expect(result.current).toEqual({ status: "error", results: [] });
	});
});

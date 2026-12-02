import { act, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { RECENT_KEY, useRecentSearches } from "./useRecentSearches";

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

const stored = () => JSON.parse(localStorage.getItem(RECENT_KEY) ?? "null");

describe("useRecentSearches", () => {
	it("loads saved searches after mount", () => {
		localStorage.setItem(RECENT_KEY, JSON.stringify(["elden ring"]));
		const { result } = renderHook(() => useRecentSearches());
		expect(result.current.recent).toEqual(["elden ring"]);
	});

	it("starts empty for a new visitor", () => {
		const { result } = renderHook(() => useRecentSearches());
		expect(result.current.recent).toEqual([]);
	});

	it("adds newest first, keeps 5, saves", () => {
		const { result } = renderHook(() => useRecentSearches());
		for (const q of ["a1", "a2", "a3", "a4", "a5", "a6"]) {
			act(() => result.current.add(q));
		}
		expect(result.current.recent).toEqual(["a6", "a5", "a4", "a3", "a2"]);
		expect(stored()).toEqual(["a6", "a5", "a4", "a3", "a2"]);
	});

	it("moves a repeat to the top, ignoring case and spaces", () => {
		const { result } = renderHook(() => useRecentSearches());
		act(() => result.current.add("Elden Ring"));
		act(() => result.current.add("minecraft"));
		act(() => result.current.add("  elden ring "));
		expect(result.current.recent).toEqual(["elden ring", "minecraft"]);
	});

	it("ignores blank text", () => {
		const { result } = renderHook(() => useRecentSearches());
		act(() => result.current.add("   "));
		expect(result.current.recent).toEqual([]);
	});

	it("removes one", () => {
		localStorage.setItem(RECENT_KEY, JSON.stringify(["a", "b"]));
		const { result } = renderHook(() => useRecentSearches());
		act(() => result.current.remove("a"));
		expect(result.current.recent).toEqual(["b"]);
		expect(stored()).toEqual(["b"]);
	});

	it.each(["{not json", '"text"', "[1,2]", '{"a":1}'])(
		"ignores corrupt storage %s",
		(raw) => {
			localStorage.setItem(RECENT_KEY, raw);
			const { result } = renderHook(() => useRecentSearches());
			expect(result.current.recent).toEqual([]);
		},
	);

	it("keeps working in memory when storage throws", () => {
		vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
			throw new Error("denied");
		});
		vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
			throw new Error("quota");
		});
		const { result } = renderHook(() => useRecentSearches());
		act(() => result.current.add("elden"));
		expect(result.current.recent).toEqual(["elden"]);
	});
});

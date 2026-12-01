import { describe, expect, it, vi } from "vitest";
import CatchAll from "./[...rest]/page";

vi.mock("next/navigation", () => ({
	notFound: () => {
		throw new Error("NEXT_NOT_FOUND");
	},
}));

describe("catch-all route", () => {
	it("renders not found", () => {
		expect(() => CatchAll()).toThrow("NEXT_NOT_FOUND");
	});
});

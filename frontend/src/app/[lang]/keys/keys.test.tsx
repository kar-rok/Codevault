import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import en from "@/i18n/dictionaries/en.json";
import type { OrderView } from "@/lib/orders/backend";

const TOKEN = "t".repeat(43);
let order: OrderView | null = null;
vi.mock("@/lib/orders/backend", () => ({
	orderByToken: async (t: string) => (t === TOKEN ? order : null),
}));
vi.mock("@/app/actions/keys", () => ({
	revealKey: vi.fn(),
	returnKey: vi.fn(),
}));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("next/navigation", () => ({
	notFound: () => {
		throw new Error("NOT_FOUND");
	},
}));

const { default: KeysPage } = await import("./[token]/page");
const page = (token: string) =>
	KeysPage({ params: Promise.resolve({ lang: "en", token }) } as never);

describe("guest key page", () => {
	beforeEach(() => {
		order = {
			id: "o-abcdefabcdef",
			status: "fulfilled",
			method: "paypal",
			email: "g@example.com",
			subtotalCents: 1000,
			discountCents: 0,
			discountCode: "",
			feeCents: 0,
			totalCents: 1000,
			createdAt: "2026-12-02T10:00:00.000Z",
			paidAt: null,
			declineReason: null,
			paymentIntentId: "",
			items: [],
			keys: [
				{
					id: "k1",
					productName: "Hades",
					vendor: "Steam",
					unitCents: 1000,
					state: "unrevealed",
					code: "",
					refundCents: 0,
					refundTo: "none",
					refundOwed: false,
					imageKey: null,
				},
				{
					id: "k2",
					productName: "Celeste",
					vendor: "Steam",
					unitCents: 500,
					state: "revealed",
					code: "ABC-123",
					refundCents: 0,
					refundTo: "none",
					refundOwed: false,
					imageKey: null,
				},
			],
		};
	});

	it("renders a card per key", async () => {
		render(await page(TOKEN));
		expect(screen.getAllByText(en.keys.title)).toHaveLength(2);
		expect(screen.getByText("ABC-123")).toBeInTheDocument();
		expect(screen.getByText("Hades")).toBeInTheDocument();
	});

	it("bad token is a 404", async () => {
		await expect(page("nope")).rejects.toThrow("NOT_FOUND");
	});

	it("non-fulfilled order is a 404", async () => {
		order = { ...(order as OrderView), status: "incomplete" };
		await expect(page(TOKEN)).rejects.toThrow("NOT_FOUND");
	});
});

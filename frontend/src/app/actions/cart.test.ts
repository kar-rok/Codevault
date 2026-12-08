import { beforeEach, describe, expect, it, vi } from "vitest";
import { offer, productPage } from "../../../test/catalog-fixtures";

type Line = { slug: string; vendor: string; qty: number };
const lines: Line[] = [];
const cache = vi.hoisted(() => ({
	revalidatePath: vi.fn(),
	refresh: vi.fn(),
}));
const getProduct = vi.fn(async (slug: string) =>
	slug === "missing"
		? null
		: productPage({
				recommended: [offer({ vendorName: "Top" })],
				others: [offer({ vendorName: "Other" })],
			}),
);
const setQty = vi.fn(async (slug: string, vendor: string, qty: number) => {
	const line = lines.find((l) => l.slug === slug && l.vendor === vendor);
	if (line) line.qty = qty;
	return [...lines];
});
vi.mock("@/lib/cart", () => ({
	addLine: vi.fn(async (slug: string, vendor: string) => {
		lines.push({ slug, vendor, qty: 1 });
		return [...lines];
	}),
	setQty: (...a: [string, string, number]) => setQty(...a),
	removeLine: vi.fn(async (slug: string, vendor: string) => {
		const i = lines.findIndex((l) => l.slug === slug && l.vendor === vendor);
		if (i >= 0) lines.splice(i, 1);
		return [...lines];
	}),
}));
vi.mock("@/lib/catalog", () => ({
	viewerCountry: () => "LT",
	getCatalog: () => ({ getProduct }),
}));
vi.mock("next/cache", () => cache);
vi.mock("next/navigation", () => ({
	redirect: (to: string) => {
		throw new Error(`REDIRECT ${to}`);
	},
}));

const { addToCart, removeFromCart, updateQty } = await import("./cart");

beforeEach(() => {
	lines.length = 0;
	cache.revalidatePath.mockClear();
	cache.refresh.mockClear();
	getProduct.mockClear();
	setQty.mockClear();
});

describe("addToCart", () => {
	it("null vendor adds the featured offer and returns the priced cart", async () => {
		const res = await addToCart("x", null, "modal", "en");
		expect(res).toMatchObject({ ok: true, count: 1 });
		expect(res.ok && res.cart.lines[0]).toMatchObject({
			slug: "x",
			vendor: "Top",
		});
		expect(lines[0]).toMatchObject({ slug: "x", vendor: "Top" });
	});

	it("loads the product once for the offer and the price", async () => {
		await addToCart("x", "Other", "modal", "en");
		expect(lines[0].vendor).toBe("Other");
		expect(getProduct).toHaveBeenCalledTimes(1);
	});

	it("refuses unknown vendors and products", async () => {
		expect(await addToCart("x", "Nope", "modal", "en")).toMatchObject({
			ok: false,
			error: "unavailable",
		});
		expect(await addToCart("missing", null, "modal", "en")).toMatchObject({
			ok: false,
			error: "unavailable",
		});
		expect(lines).toEqual([]);
	});

	it("buy mode redirects to checkout", async () => {
		await expect(addToCart("x", "Top", "buy", "en")).rejects.toThrow(
			"REDIRECT /en/checkout",
		);
		expect(lines).toHaveLength(1);
	});

	it("refreshes the page only when asked (cart pages)", async () => {
		await addToCart("x", "Top", "modal", "en");
		expect(cache.refresh).not.toHaveBeenCalled();
		await addToCart("x", "Top", "modal", "en", true);
		expect(cache.refresh).toHaveBeenCalledTimes(1);
	});

	it("reports a failed write instead of throwing", async () => {
		getProduct.mockRejectedValueOnce(new Error("backend down"));
		expect(await addToCart("x", null, "modal", "en")).toMatchObject({
			ok: false,
			error: "failed",
		});
	});
});

describe("quantity and removal", () => {
	beforeEach(() => {
		lines.push({ slug: "x", vendor: "Top", qty: 2 });
	});

	it("updateQty writes the quantity and refreshes the cart page", async () => {
		const res = await updateQty("x", "Top", 3);
		expect(res).toMatchObject({ ok: true, count: 3 });
		expect(cache.refresh).toHaveBeenCalledTimes(1);
	});

	it("removeFromCart drops the line", async () => {
		expect(await removeFromCart("x", "Top")).toMatchObject({
			ok: true,
			count: 0,
		});
	});

	it("reports a failed write", async () => {
		setQty.mockRejectedValueOnce(new Error("backend down"));
		expect(await updateQty("x", "Top", 3)).toMatchObject({
			ok: false,
			error: "failed",
		});
	});
});

describe("narrow refresh", () => {
	it("never revalidates the whole layout", async () => {
		lines.push({ slug: "x", vendor: "Top", qty: 1 });
		await addToCart("x", "Top", "modal", "en", true);
		await updateQty("x", "Top", 2);
		await removeFromCart("x", "Top");
		expect(cache.revalidatePath).not.toHaveBeenCalled();
	});
});

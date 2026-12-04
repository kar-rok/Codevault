import { beforeEach, describe, expect, it, vi } from "vitest";

type Set = { name: string; value: string; opts?: Record<string, unknown> };
const jar = new Map<string, string>();
const sets: Set[] = [];
let session: { id: string; email: string; name: string } | null = null;

vi.mock("next/headers", () => ({
	cookies: async () => ({
		get: (name: string) =>
			jar.has(name) ? { name, value: jar.get(name) } : undefined,
		set: (name: string, value: string, opts?: Record<string, unknown>) => {
			jar.set(name, value);
			sets.push({ name, value, opts });
		},
		delete: (name: string) => jar.delete(name),
	}),
}));
vi.mock("@/lib/auth/session", () => ({ getSession: async () => session }));

const { addLine, clearCart, getCart, mergeGuestCart, removeLine, setQty } =
	await import("./index");
const { getAccountCart } = await import("./store");

describe("lib/cart", () => {
	beforeEach(() => {
		jar.clear();
		sets.length = 0;
		session = null;
		(globalThis as { __cvCart?: unknown }).__cvCart = undefined;
	});

	it("guest cart lives in cv_cart cookie", async () => {
		await addLine("a", "s");
		const set = sets.at(-1);
		expect(set?.name).toBe("cv_cart");
		expect(set?.opts).toMatchObject({
			httpOnly: true,
			sameSite: "lax",
			path: "/",
			maxAge: 86400,
		});
		expect(await getCart()).toEqual([{ slug: "a", vendor: "s", qty: 1 }]);
		await setQty("a", "s", 3);
		expect((await getCart())[0].qty).toBe(3);
		await removeLine("a", "s");
		expect(await getCart()).toEqual([]);
	});

	it("logged-in cart lives in the store", async () => {
		session = { id: "user-u", email: "u@x", name: "u" };
		await addLine("a", "s");
		expect(sets).toHaveLength(0);
		expect(getAccountCart("user-u")).toEqual([
			{ slug: "a", vendor: "s", qty: 1 },
		]);
		await clearCart();
		expect(await getCart()).toEqual([]);
	});

	it("mergeGuestCart merges cookie lines into account", () => {
		mergeGuestCart("u", JSON.stringify([{ slug: "a", vendor: "s", qty: 2 }]));
		expect(getAccountCart("u")).toEqual([{ slug: "a", vendor: "s", qty: 2 }]);
	});
});

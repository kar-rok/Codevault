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

type Line = { productSlug: string; vendor: string; qty: number };
// The backend cart of the one signed-in session.
let stored: Line[] = [];
let down = false;
const setCart = vi.fn(async ({ lines }: { lines: Line[] }) => {
	if (down) throw new Error("backend down");
	stored = lines;
	return { lines };
});
vi.mock("@/lib/grpc/client", () => ({
	cartClient: () => ({
		getCart: async () => {
			if (down) throw new Error("backend down");
			return { lines: stored };
		},
		setCart,
	}),
}));

const { addLine, clearCart, getCart, removeLine, setQty } = await import(
	"./index"
);
const { mergeGuestCart } = await import("./backend");

describe("lib/cart", () => {
	beforeEach(() => {
		jar.clear();
		sets.length = 0;
		session = null;
		stored = [];
		down = false;
		setCart.mockClear();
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

	it("signed-in cart reads and writes through the backend", async () => {
		session = { id: "user-u", email: "u@x", name: "u" };
		stored = [{ productSlug: "a", vendor: "s", qty: 1 }];
		await addLine("a", "s");
		await addLine("b", "s");
		expect(sets).toHaveLength(0);
		expect(stored).toEqual([
			{ productSlug: "a", vendor: "s", qty: 2 },
			{ productSlug: "b", vendor: "s", qty: 1 },
		]);
		expect(await getCart()).toEqual([
			{ slug: "a", vendor: "s", qty: 2 },
			{ slug: "b", vendor: "s", qty: 1 },
		]);
		await clearCart();
		expect(stored).toEqual([]);
		expect(await getCart()).toEqual([]);
	});

	it("backend cart failure reads as empty", async () => {
		session = { id: "user-u", email: "u@x", name: "u" };
		down = true;
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		expect(await getCart()).toEqual([]);
		expect(error).toHaveBeenCalledWith("[cart] get failed:", "backend down");
		error.mockRestore();
	});

	it("guest cart merges into the backend on sign-in", async () => {
		stored = [{ productSlug: "a", vendor: "s", qty: 9 }];
		await mergeGuestCart(
			JSON.stringify([
				{ slug: "a", vendor: "s", qty: 2 },
				{ slug: "b", vendor: "s", qty: 1 },
				// The backend refuses this slug; it must not sink the merge.
				{ slug: "Bad Slug", vendor: "s", qty: 1 },
			]),
			"fresh-token",
		);
		expect(setCart).toHaveBeenCalledWith(expect.anything(), {
			headers: { "x-session-token": "fresh-token" },
		});
		expect(stored).toEqual([
			{ productSlug: "a", vendor: "s", qty: 10 },
			{ productSlug: "b", vendor: "s", qty: 1 },
		]);
	});

	it("an empty guest cart leaves the backend cart alone", async () => {
		await mergeGuestCart(undefined, "fresh-token");
		expect(setCart).not.toHaveBeenCalled();
	});
});

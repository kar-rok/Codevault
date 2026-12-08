// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";

const { viewableOrder, verifyTurnstile, jar } = vi.hoisted(() => ({
	viewableOrder: vi.fn(),
	verifyTurnstile: vi.fn(),
	jar: { set: vi.fn() },
}));
vi.mock("@/lib/orders/backend", () => ({ viewableOrder }));
vi.mock("@/lib/checkout/human", async (real) => ({
	...(await real<typeof import("@/lib/checkout/human")>()),
	verifyTurnstile,
}));
vi.mock("next/headers", () => ({ cookies: async () => jar }));
const refresh = vi.hoisted(() => vi.fn());
vi.mock("next/cache", () => ({ refresh }));

const { verifyHuman } = await import("./human");
const { isHuman } = await import("@/lib/checkout/human");

const ORDER = "o-aaaaaaaaaaaa";

describe("verifyHuman", () => {
	beforeEach(() => {
		vi.clearAllMocks();
		viewableOrder.mockResolvedValue({ id: ORDER });
	});

	it("sets the cookie only when Cloudflare accepts", async () => {
		verifyTurnstile.mockResolvedValue(false);
		expect(await verifyHuman(ORDER, "token")).toEqual({ ok: false });
		expect(jar.set).not.toHaveBeenCalled();
		expect(refresh).not.toHaveBeenCalled();

		verifyTurnstile.mockResolvedValue(true);
		expect(await verifyHuman(ORDER, "token")).toEqual({ ok: true });
		expect(refresh).toHaveBeenCalledTimes(1);
		expect(verifyTurnstile).toHaveBeenCalledWith("token", expect.any(String));
		const [name, value, options] = jar.set.mock.calls[0];
		expect(name).toBe("cv_human");
		expect(isHuman(value, ORDER)).toBe(true);
		expect(options).toMatchObject({
			httpOnly: true,
			sameSite: "lax",
			path: "/",
			maxAge: 86_400,
		});
	});

	it("refuses an order the visitor cannot view", async () => {
		verifyTurnstile.mockResolvedValue(true);
		viewableOrder.mockResolvedValue(null);
		expect(await verifyHuman("o-bbbbbbbbbbbb", "token")).toEqual({
			ok: false,
		});
		expect(await verifyHuman(ORDER, "")).toEqual({ ok: false });
		expect(jar.set).not.toHaveBeenCalled();
	});
});

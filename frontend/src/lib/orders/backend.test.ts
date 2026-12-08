// @vitest-environment node
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { beforeEach, describe, expect, it, vi } from "vitest";

const orders = {
	createOrder: vi.fn(),
	payWithWallet: vi.fn(),
	listBoughtTogether: vi.fn(),
	getOrder: vi.fn(),
};
vi.mock("@/lib/grpc/client", () => ({ ordersClient: () => orders }));
vi.mock("@/lib/cart", () => ({
	getCart: async () => [{ slug: "elden-ring", vendor: "PixelVault", qty: 2 }],
}));
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
	cookies: async () => ({
		get: (n: string) => (jar.has(n) ? { value: jar.get(n) } : undefined),
	}),
}));

const { accountOrder, createOrder, listBoughtTogether, payWithWallet } =
	await import("./backend");

describe("createOrder", () => {
	beforeEach(() => {
		jar.clear();
		orders.createOrder.mockReset();
	});

	it("sends the cookie's discount code and reports a refusal", async () => {
		jar.set("cv_discount", "WELCOME10");
		orders.createOrder.mockResolvedValue({
			orderId: "",
			accessToken: "",
			shortfalls: [],
			discountReason: "used",
		});
		expect(await createOrder({ method: "wallet", email: "a@b.lt" })).toEqual({
			discountRefused: "used",
		});
		expect(orders.createOrder).toHaveBeenCalledWith(
			expect.objectContaining({ discountCode: "WELCOME10" }),
		);
	});

	it("sends no code without the cookie or with a malformed one", async () => {
		orders.createOrder.mockResolvedValue({
			orderId: "o-abcdefabcdef",
			accessToken: "t",
			shortfalls: [],
			discountReason: "",
		});
		expect(await createOrder({ method: "wallet", email: "a@b.lt" })).toEqual({
			orderId: "o-abcdefabcdef",
			token: "t",
		});
		jar.set("cv_discount", "x'; --");
		await createOrder({ method: "wallet", email: "a@b.lt" });
		for (const [req] of orders.createOrder.mock.calls) {
			expect(req.discountCode).toBe("");
		}
	});
});

describe("payWithWallet", () => {
	it("tells a used discount code apart from other conflicts", async () => {
		orders.payWithWallet.mockRejectedValueOnce(
			new ConnectError("discount_used", Code.FailedPrecondition),
		);
		expect(await payWithWallet("o-abcdefabcdef")).toBe("discount");
		orders.payWithWallet.mockRejectedValueOnce(
			new ConnectError("conflict", Code.FailedPrecondition),
		);
		expect(await payWithWallet("o-abcdefabcdef")).toBe("conflict");
	});
});

describe("listBoughtTogether", () => {
	it("returns the backend ranking, or nothing when it fails", async () => {
		orders.listBoughtTogether.mockResolvedValueOnce({
			productSlugs: ["a", "b"],
		});
		expect(await listBoughtTogether(["x"], 3)).toEqual(["a", "b"]);
		expect(orders.listBoughtTogether).toHaveBeenCalledWith({
			productSlugs: ["x"],
			limit: 3,
		});
		vi.spyOn(console, "error").mockImplementation(() => {});
		orders.listBoughtTogether.mockRejectedValueOnce(new Error("down"));
		expect(await listBoughtTogether(["x"], 3)).toEqual([]);
	});
});

describe("accountOrder", () => {
	const proto = (over: Record<string, unknown>) => ({
		order: {
			id: "o-abcdefabcdef",
			status: "declined",
			method: "bank-seb",
			email: "a@b.lt",
			subtotalCents: 1000,
			discountCents: 0,
			discountCode: "",
			feeCents: 49,
			totalCents: 1049,
			createdAt: timestampFromDate(new Date("2026-12-02T10:00:00Z")),
			paymentIntentId: "",
			declineReason: "",
			items: [
				{
					productSlug: "a",
					productName: "Hades",
					vendor: "s",
					qty: 1,
					unitCents: 1000,
					imageKey: "",
				},
			],
			keys: [],
			...over,
		},
	});

	beforeEach(() => orders.getOrder.mockReset());

	it("maps payment facts and asks with the session only", async () => {
		jar.set("cv_last_order", "o-zzzzzzzzzzzz");
		orders.getOrder.mockResolvedValueOnce(
			proto({
				status: "paid_unfulfilled",
				declineReason: "out_of_stock",
				paidAt: timestampFromDate(new Date("2026-12-02T10:01:00Z")),
			}),
		);
		const view = await accountOrder("o-abcdefabcdef");
		expect(orders.getOrder).toHaveBeenCalledWith({
			orderId: "o-abcdefabcdef",
			owner: { orderId: "", token: "" },
		});
		expect(view).toMatchObject({
			paidAt: "2026-12-02T10:01:00.000Z",
			declineReason: "out_of_stock",
			items: [expect.objectContaining({ imageKey: null })],
		});
	});

	it("reads an unset paid date and an unknown reason as null", async () => {
		orders.getOrder.mockResolvedValueOnce(proto({ declineReason: "nope" }));
		expect(await accountOrder("o-abcdefabcdef")).toMatchObject({
			paidAt: null,
			declineReason: null,
		});
	});

	it("is null for a malformed, unknown or foreign order", async () => {
		expect(await accountOrder("o-abc'; --")).toBeNull();
		expect(orders.getOrder).not.toHaveBeenCalled();
		orders.getOrder.mockRejectedValueOnce(
			new ConnectError("not found", Code.NotFound),
		);
		expect(await accountOrder("o-abcdefabcdef")).toBeNull();
	});
});

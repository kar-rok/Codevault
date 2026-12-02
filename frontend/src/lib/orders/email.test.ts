import { afterEach, describe, expect, it, vi } from "vitest";
import type { OrderView } from "./backend";
import { sendPurchaseEmails } from "./email";

const order: OrderView = {
	id: "o-abcdefabcdef",
	status: "fulfilled",
	method: "paypal",
	email: "buyer@example.com",
	subtotalCents: 1000,
	feeCents: 85,
	totalCents: 1085,
	createdAt: "2026-12-02T10:00:00.000Z",
	items: [
		{ slug: "a", name: "Hades", vendor: "PixelVault", qty: 1, unitCents: 1000 },
	],
	keys: [],
};
const token = "t".repeat(43);

describe("sendPurchaseEmails", () => {
	afterEach(() => vi.restoreAllMocks());

	it("prints the confirmation and the keys link to the console", () => {
		const info = vi.spyOn(console, "info").mockImplementation(() => {});
		sendPurchaseEmails(order, token, "http://localhost:3000", "en");
		expect(info).toHaveBeenCalledTimes(2);
		const [confirm, ready] = info.mock.calls.map((c) => String(c[0]));
		expect(confirm).toContain("buyer@example.com");
		expect(confirm).toContain("o-abcdefabcdef");
		expect(confirm).toContain("€10.85");
		expect(confirm).toContain("PayPal");
		expect(ready).toContain(`http://localhost:3000/en/keys/${token}`);
	});
});

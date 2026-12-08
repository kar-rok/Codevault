import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthEnv } from "@/lib/auth/auth-env";
import type { OrderView } from "./backend";
import { sendPurchaseEmails } from "./email";

const order: OrderView = {
	id: "o-abcdefabcdef",
	status: "fulfilled",
	method: "bank-seb",
	email: "buyer@example.com",
	subtotalCents: 1000,
	discountCents: 0,
	discountCode: "",
	feeCents: 85,
	totalCents: 1085,
	createdAt: "2026-12-02T10:00:00.000Z",
	paidAt: null,
	declineReason: null,
	paymentIntentId: "",
	items: [
		{
			slug: "a",
			name: "Hades",
			vendor: "PixelVault",
			qty: 1,
			unitCents: 1000,
			imageKey: null,
		},
	],
	keys: [],
};
const token = "t".repeat(43);

const devEnv = { production: false, emailFrom: "Codevault <x@y.z>" } as AuthEnv;
const liveEnv = { ...devEnv, resendApiKey: "re_test" } as AuthEnv;

type Sent = {
	from: string;
	to: string;
	subject: string;
	html: string;
	text: string;
};

function fakeResend(error: { message: string } | null = null) {
	const sent: Sent[] = [];
	const keys: string[] = [];
	const sender = (key: string) => {
		keys.push(key);
		return {
			emails: {
				send: async (mail: Sent) => {
					sent.push(mail);
					return { data: error ? null : { id: "e" }, error };
				},
			},
		} as never;
	};
	return { sent, keys, sender };
}

describe("sendPurchaseEmails", () => {
	afterEach(() => vi.restoreAllMocks());

	it("prints in dev without a Resend key", async () => {
		const info = vi.spyOn(console, "info").mockImplementation(() => {});
		const resend = fakeResend();
		await sendPurchaseEmails(
			order,
			token,
			"http://localhost:3000",
			"en",
			devEnv,
			resend.sender,
		);
		expect(resend.sent).toHaveLength(0);
		expect(info).toHaveBeenCalledTimes(2);
		const [confirm, ready] = info.mock.calls.map((c) => String(c[0]));
		expect(confirm).toContain("buyer@example.com");
		expect(confirm).toContain("o-abcdefabcdef");
		expect(confirm).toContain("€10.85");
		expect(confirm).toContain("SEB (test bank)");
		expect(ready).toContain(`http://localhost:3000/en/keys/${token}`);
	});

	it("sends both emails through Resend when configured", async () => {
		const info = vi.spyOn(console, "info").mockImplementation(() => {});
		const resend = fakeResend();
		const link = `https://codevault.example/en/keys/${token}`;
		await sendPurchaseEmails(
			{ ...order, items: [{ ...order.items[0], name: "<b>Hades</b>" }] },
			token,
			"https://codevault.example",
			"en",
			liveEnv,
			resend.sender,
		);
		expect(resend.keys).toEqual(["re_test", "re_test"]);
		expect(resend.sent.map((m) => m.subject)).toEqual([
			"Purchase confirmation",
			"Your keys are ready",
		]);
		for (const mail of resend.sent) {
			expect(mail.to).toBe("buyer@example.com");
			expect(mail.from).toBe("Codevault <x@y.z>");
			expect(mail.text).toContain("o-abcdefabcdef");
		}
		const [confirm, ready] = resend.sent;
		expect(confirm.text).toContain("€10.85");
		expect(confirm.text).toContain("<b>Hades</b>");
		// Catalog text is escaped in the HTML body.
		expect(confirm.html).toContain("&lt;b&gt;Hades&lt;/b&gt;");
		expect(confirm.html).not.toContain("<b>Hades</b>");
		expect(ready.text).toContain(link);
		expect(ready.html).toContain(`href="${link}"`);
		expect(info).not.toHaveBeenCalled();
	});

	it("a send failure is logged without the address and does not throw", async () => {
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const resend = fakeResend({ message: "rejected" });
		await expect(
			sendPurchaseEmails(
				order,
				token,
				"https://x",
				"en",
				liveEnv,
				resend.sender,
			),
		).resolves.toBeUndefined();
		expect(error).toHaveBeenCalledTimes(2);
		for (const call of error.mock.calls) {
			expect(call).toEqual(["[email] purchase email failed", "o-abcdefabcdef"]);
		}
		expect(JSON.stringify(error.mock.calls)).not.toContain("buyer@example.com");
	});

	it("a thrown send error does not throw either", async () => {
		const error = vi.spyOn(console, "error").mockImplementation(() => {});
		const sender = () =>
			({
				emails: {
					send: async () => {
						throw new Error("network to buyer@example.com");
					},
				},
			}) as never;
		await sendPurchaseEmails(order, token, "https://x", "en", liveEnv, sender);
		expect(JSON.stringify(error.mock.calls)).not.toContain("buyer@example.com");
	});

	it("does not mail demo addresses", async () => {
		vi.spyOn(console, "info").mockImplementation(() => {});
		const resend = fakeResend();
		await sendPurchaseEmails(
			{ ...order, email: "demo-1@demo.codevault.invalid" },
			token,
			"https://x",
			"en",
			liveEnv,
			resend.sender,
		);
		expect(resend.sent).toHaveLength(0);
	});
});

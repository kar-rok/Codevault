import { describe, expect, it, vi } from "vitest";
import type { AuthEnv } from "./auth-env";
import { magicLinkText, sendMagicLinkEmail } from "./email";

const env = (over: Partial<AuthEnv> = {}): AuthEnv => ({
	production: false,
	secret: "s",
	baseURL: "http://localhost:3000",
	turnstileSiteKey: "k",
	turnstileSecretKey: "t",
	emailFrom: "Codevault <no-reply@codevault.example>",
	...over,
});
const mail = {
	to: "a@b.lt",
	url: "http://x/verify",
	lang: "en",
	newUser: false,
};

describe("sendMagicLinkEmail", () => {
	it("without a key outside production logs and skips Resend", async () => {
		const info = vi.spyOn(console, "info").mockImplementation(() => {});
		const sender = vi.fn();
		await sendMagicLinkEmail(mail, env(), sender);
		expect(sender).not.toHaveBeenCalled();
		expect(info).toHaveBeenCalledWith(expect.stringContaining(mail.url));
	});

	it("without a key in production refuses to log the link", async () => {
		const info = vi.spyOn(console, "info").mockImplementation(() => {});
		await expect(
			sendMagicLinkEmail(mail, env({ production: true }), vi.fn()),
		).rejects.toThrow("RESEND_API_KEY");
		expect(info).not.toHaveBeenCalled();
	});

	it("with a key sends through Resend from EMAIL_FROM", async () => {
		const send = vi.fn(async () => ({ data: { id: "1" }, error: null }));
		const sender = vi.fn(() => ({ emails: { send } }) as never);
		await sendMagicLinkEmail(mail, env({ resendApiKey: "re_1" }), sender);
		expect(sender).toHaveBeenCalledWith("re_1");
		expect(send).toHaveBeenCalledWith(
			expect.objectContaining({
				from: "Codevault <no-reply@codevault.example>",
				to: "a@b.lt",
				text: expect.stringContaining(mail.url),
			}),
		);
	});
});

describe("magicLinkText", () => {
	it.each(["en", "lt"])(
		"%s: a new address is told it creates an account",
		(lang) => {
			const signUp = magicLinkText({ ...mail, lang, newUser: true }).text;
			const signIn = magicLinkText({ ...mail, lang, newUser: false }).text;
			expect(signUp).not.toBe(signIn);
			expect(signUp).toMatch(
				lang === "en"
					? /create[\s\S]*accept the terms/
					: /sukuriate paskyrą[\s\S]*sutinkate/,
			);
		},
	);
});

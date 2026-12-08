// @vitest-environment node
import { describe, expect, it, vi } from "vitest";
import { isHuman, signHuman, verifyTurnstile } from "./human";

const NOW = 1_800_000_000_000;
const DAY = 86_400_000;

describe("human cookie", () => {
	it("signs and accepts a cookie for its order", () => {
		const cookie = signHuman("o-aaaaaaaaaaaa", NOW);
		expect(cookie.startsWith(`o-aaaaaaaaaaaa.${NOW + DAY}.`)).toBe(true);
		expect(isHuman(cookie, "o-aaaaaaaaaaaa", NOW + DAY - 1)).toBe(true);
	});

	it("refuses a cookie for another order or past its expiry", () => {
		const cookie = signHuman("o-aaaaaaaaaaaa", NOW);
		expect(isHuman(cookie, "o-bbbbbbbbbbbb", NOW)).toBe(false);
		expect(isHuman(cookie, "o-aaaaaaaaaaaa", NOW + DAY)).toBe(false);
		// Moving another order's id into a valid cookie breaks its signature.
		const swapped = cookie.replace("o-aaaaaaaaaaaa", "o-bbbbbbbbbbbb");
		expect(isHuman(swapped, "o-bbbbbbbbbbbb", NOW)).toBe(false);
		expect(isHuman(undefined, "o-aaaaaaaaaaaa", NOW)).toBe(false);
	});

	it("refuses a tampered signature", () => {
		const cookie = signHuman("o-aaaaaaaaaaaa", NOW);
		const [id, expiry, mac] = cookie.split(".");
		const flipped = `${mac.slice(0, -1)}${mac.endsWith("A") ? "B" : "A"}`;
		for (const bad of [
			`${id}.${expiry}.${flipped}`,
			`${id}.${Number(expiry) + DAY}.${mac}`,
			`${id}.${expiry}`,
			`${id}.${expiry}.${mac}.x`,
			"",
		]) {
			expect(isHuman(bad, "o-aaaaaaaaaaaa", NOW)).toBe(false);
		}
	});
});

describe("verifyTurnstile", () => {
	const reply = (body: unknown, status = 200) =>
		vi.fn(async () => new Response(JSON.stringify(body), { status }));

	it("is true only when Cloudflare answers success", async () => {
		const ok = reply({ success: true });
		expect(await verifyTurnstile("tok", "secret", ok)).toBe(true);
		const [url, init] = ok.mock.calls[0] as unknown as [string, RequestInit];
		expect(url).toBe(
			"https://challenges.cloudflare.com/turnstile/v0/siteverify",
		);
		expect(init.method).toBe("POST");
		const body = new URLSearchParams(String(init.body));
		expect(body.get("secret")).toBe("secret");
		expect(body.get("response")).toBe("tok");
	});

	it("verifyTurnstile is false on success:false, http error and network error", async () => {
		expect(await verifyTurnstile("tok", "s", reply({ success: false }))).toBe(
			false,
		);
		expect(
			await verifyTurnstile("tok", "s", reply({ success: true }, 500)),
		).toBe(false);
		const down = vi.fn(async () => {
			throw new Error("offline");
		});
		expect(await verifyTurnstile("tok", "s", down)).toBe(false);
	});
});

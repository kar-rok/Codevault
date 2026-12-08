import { describe, expect, it } from "vitest";
import { isPhoneRequest, isPhoneScreen } from "./device";

const headers = (values: Record<string, string>) => ({
	get: (name: string) => values[name.toLowerCase()] ?? null,
});
const ua = (agent: string) => headers({ "user-agent": agent });

const SAMSUNG_S25_FE =
	"Mozilla/5.0 (Linux; Android 15; SM-S731B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/28.0 Chrome/130.0.0.0 Mobile Safari/537.36";
const IPHONE =
	"Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1";
const IPAD =
	"Mozilla/5.0 (iPad; CPU OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/604.1";
const ANDROID_TABLET =
	"Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36";
const ANDROID_TABLET_TAGGED =
	"Mozilla/5.0 (Linux; Android 9; Tablet; rv:120.0) Gecko/120.0 Firefox/120.0";
const DESKTOP_CHROME =
	"Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

describe("isPhoneRequest", () => {
	it("trusts the mobile client hint", () => {
		expect(
			isPhoneRequest(
				headers({ "sec-ch-ua-mobile": "?1", "user-agent": DESKTOP_CHROME }),
			),
		).toBe(true);
	});

	it("reads the Samsung S25 FE user agent as a phone", () => {
		expect(isPhoneRequest(ua(SAMSUNG_S25_FE))).toBe(true);
	});

	it("reads an iPhone as a phone", () => {
		expect(isPhoneRequest(ua(IPHONE))).toBe(true);
	});

	it("tablet is not a phone", () => {
		expect(isPhoneRequest(ua(IPAD))).toBe(false);
		expect(isPhoneRequest(ua(ANDROID_TABLET_TAGGED))).toBe(false);
	});

	it("an Android tablet without Mobile is not a phone", () => {
		expect(isPhoneRequest(ua(ANDROID_TABLET))).toBe(false);
	});

	it("a desktop browser is not a phone", () => {
		expect(isPhoneRequest(ua(DESKTOP_CHROME))).toBe(false);
		expect(
			isPhoneRequest(
				headers({ "sec-ch-ua-mobile": "?0", "user-agent": DESKTOP_CHROME }),
			),
		).toBe(false);
	});

	it("is not a phone without headers", () => {
		expect(isPhoneRequest(headers({}))).toBe(false);
	});
});

describe("isPhoneScreen", () => {
	const screenOf = (width: number, height: number, coarse: boolean) => ({
		matchMedia: (q: string) => ({
			matches: coarse && q === "(hover: none) and (pointer: coarse)",
		}),
		screen: { width, height },
	});

	it("is a phone with a coarse pointer and a small screen", () => {
		expect(isPhoneScreen(screenOf(412, 915, true))).toBe(true);
	});

	it("landscape phone stays phone", () => {
		expect(isPhoneScreen(screenOf(915, 412, true))).toBe(true);
	});

	it("a tablet-sized touch screen is not a phone", () => {
		expect(isPhoneScreen(screenOf(1024, 1366, true))).toBe(false);
	});

	it("a small window with a mouse is not a phone", () => {
		expect(isPhoneScreen(screenOf(412, 915, false))).toBe(false);
	});
});

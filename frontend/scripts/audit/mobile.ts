// Mobile pass on the audit build with the installed Chrome (playwright-core,
// no browser download): no sideways scroll at 360/390/768 px on any crawled
// route, a full-page screenshot of each, and the touch flows at 390 px.
// Needs .audit/links.json from links.ts. Usage: bun scripts/audit/mobile.ts
import { mkdirSync } from "node:fs";
import { type Browser, chromium, type Page } from "playwright-core";
import { AUDIT } from "./env";
import { crawledPaths } from "./links";
import {
	CART_COOKIE,
	LIGHTHOUSE_PAGES,
	ORDER_SEARCH_MISS,
	PRODUCT_SLUG,
} from "./pages";
import { SEEDED_USER, signedInCookie } from "./session";

const VIEWPORTS = [
	{ width: 360, height: 740 },
	{ width: 390, height: 844 },
	{ width: 768, height: 1024 },
];
const SHOTS = `${AUDIT.outDir}mobile/`;
const host = new URL(AUDIT.base).hostname;

type Ctx = { browser: Browser; session: string };

async function newPage(
	ctx: Ctx,
	width: number,
	height: number,
	cookies: Record<string, string>,
) {
	const context = await ctx.browser.newContext({
		viewport: { width, height },
		isMobile: width < 768,
		hasTouch: true,
	});
	await context.addCookies(
		Object.entries(cookies).map(([name, value]) => ({
			name,
			value,
			domain: host,
			path: "/",
		})),
	);
	return context.newPage();
}

const slugOf = (path: string) =>
	path.replace(/^\//, "").replace(/[^a-z0-9]+/gi, "_") || "root";

const [cartName, cartValue] = CART_COOKIE.split("=");

// Crawled routes, the cart pages with a line in the cart, and the orders
// search's empty state (its route is already shown without a query).
function overflowTargets() {
	const withCart = LIGHTHOUSE_PAGES.filter((p) => p.cart).map((p) => ({
		path: p.path,
		signedIn: false,
		cart: true,
	}));
	return [
		...crawledPaths().map((p) => ({ ...p, cart: false })),
		...withCart,
		{ path: ORDER_SEARCH_MISS, signedIn: true, cart: false },
	];
}

async function overflowPass(ctx: Ctx): Promise<string[]> {
	const failures: string[] = [];
	for (const { path, signedIn, cart } of overflowTargets()) {
		for (const { width, height } of VIEWPORTS) {
			const page = await newPage(ctx, width, height, {
				...(signedIn && { "better-auth.session_token": ctx.session }),
				...(cart && { [cartName]: cartValue }),
			});
			await page.goto(AUDIT.base + path, { waitUntil: "networkidle" });
			// A mobile layout viewport widens to fit overflowing content, so
			// innerWidth can't be trusted; compare with the device width.
			const scroll = await page.evaluate(
				() => document.documentElement.scrollWidth,
			);
			if (scroll > width)
				failures.push(`${width}px ${path}: scrollWidth ${scroll} > ${width}`);
			for (const el of await page.evaluate(clippedElements, width))
				failures.push(`${width}px ${path}: cut off at the edge: ${el}`);
			await page.screenshot({
				path: `${SHOTS}${width}-${signedIn ? "in-" : ""}${cart ? "cart-" : ""}${slugOf(path)}.png`,
				fullPage: true,
			});
			await page.context().close();
		}
	}
	return failures;
}

// The body hides horizontal overflow, so scrollWidth alone misses content
// that is simply cut off. Reports elements past either viewport edge that no
// scrolling or clipping container (other than html/body) holds, outermost
// offender only. Runs in the page.
function clippedElements(vw: number): string[] {
	const outside = (r: DOMRect) => r.right > vw + 1 || r.left < -1;
	// Held: a scroll container lets the user reach it, or a clipping box
	// that itself fits on screen cuts it on purpose (carousels, truncation).
	const held = (el: Element) => {
		for (
			let p = el.parentElement;
			p && p !== document.body;
			p = p.parentElement
		) {
			const style = getComputedStyle(p);
			if (style.position === "fixed") return true;
			if (style.overflowX === "auto" || style.overflowX === "scroll")
				return true;
			if (style.overflowX !== "visible" && !outside(p.getBoundingClientRect()))
				return true;
		}
		return false;
	};
	const found: Element[] = [];
	for (const el of document.body.querySelectorAll("*")) {
		const r = el.getBoundingClientRect();
		if (!r.width || !r.height || !outside(r)) continue;
		if (getComputedStyle(el).position === "fixed" || held(el)) continue;
		if (found.some((f) => f.contains(el))) continue;
		found.push(el);
	}
	return found.slice(0, 3).map((el) => {
		const cls = el.getAttribute("class")?.split(" ").slice(0, 4).join(".");
		const text = (el.textContent ?? "").trim().slice(0, 30);
		return `<${el.tagName.toLowerCase()}${cls ? `.${cls}` : ""}> "${text}"`;
	});
}

type Flow = { name: string; run: (page: Page) => Promise<void> };

const FLOWS: (Flow & { signedIn?: boolean })[] = [
	{
		name: "open and close the navigation menu",
		run: async (page) => {
			await page.goto(`${AUDIT.base}/en`);
			await page.getByRole("button", { name: "Open menu" }).tap();
			const menu = page.getByRole("dialog", { name: "Open menu" });
			await menu.waitFor();
			await menu.getByRole("button", { name: "Close menu" }).tap();
			await menu.waitFor({ state: "detached" });
		},
	},
	{
		name: "add to cart, open the cart, go to payment",
		run: async (page) => {
			await page.goto(`${AUDIT.base}/en/${PRODUCT_SLUG}`);
			await page
				.getByRole("button", { name: /add to cart/i })
				.first()
				.tap();
			await page.getByRole("link", { name: "View cart" }).tap();
			await page.waitForURL(/\/en\/checkout$/);
			await page.getByRole("link", { name: "Proceed to checkout" }).tap();
			await page.waitForURL(/\/en\/checkout\/payment/);
		},
	},
	{
		name: "open the account sidebar",
		signedIn: true,
		run: async (page) => {
			await page.goto(`${AUDIT.base}/en/account`);
			const nav = page.getByRole("navigation", { name: /account/i });
			await nav.getByText("Balance", { exact: true }).tap();
			await nav.getByRole("link", { name: "Transactions" }).tap();
			await page.waitForURL(/\/en\/account\/balance\/transactions$/);
		},
	},
	{
		name: "fill and submit the login form (captcha error expected)",
		run: async (page) => {
			await page.goto(`${AUDIT.base}/en/login`);
			await page.getByLabel("Email address").tap();
			await page.getByLabel("Email address").fill("audit@example.com");
			await page.getByRole("button", { name: "Send magic link" }).tap();
			await page.getByRole("alert").first().waitFor({ timeout: 15_000 });
		},
	},
];

async function flowPass(ctx: Ctx): Promise<string[]> {
	const failures: string[] = [];
	for (const flow of FLOWS) {
		const page = await newPage(
			ctx,
			390,
			844,
			flow.signedIn ? { "better-auth.session_token": ctx.session } : {},
		);
		page.setDefaultTimeout(10_000);
		try {
			await flow.run(page);
			console.log(`ok   flow: ${flow.name}`);
		} catch (err) {
			const reason = err instanceof Error ? err.message.split("\n")[0] : err;
			failures.push(`flow "${flow.name}": ${reason}`);
			await page.screenshot({
				path: `${SHOTS}flow-${slugOf(flow.name)}.png`,
				fullPage: true,
			});
		}
		await page.context().close();
	}
	return failures;
}

async function main() {
	mkdirSync(SHOTS, { recursive: true });
	const session = (await signedInCookie(SEEDED_USER)).value;
	const browser = await chromium.launch({ executablePath: AUDIT.chrome });
	try {
		const ctx = { browser, session };
		const failures = [...(await overflowPass(ctx)), ...(await flowPass(ctx))];
		for (const f of failures) console.log(`FAIL ${f}`);
		console.log(
			`mobile: ${failures.length} failure(s); screenshots in ${SHOTS}`,
		);
		if (failures.length) process.exitCode = 1;
	} finally {
		await browser.close();
	}
}

// Bun sets import.meta.main; @types/node 20 does not declare it.
if ((import.meta as { main?: boolean }).main) await main();

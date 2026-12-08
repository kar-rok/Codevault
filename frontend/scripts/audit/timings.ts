// Interaction timings on the audit stack (desktop Chrome, guest): add to
// cart → header badge, quantity + → new quantity, and landing → product
// client navigation (click → loading skeleton, click → product heading).
// Not part of `bun run audit`: run it against a stack from `stack.sh up`.
// LATENCY=ms adds that much round-trip latency to every browser request
// (Chrome network emulation), standing in for a phone far from the server.
// Usage: [LATENCY=300] bun scripts/audit/timings.ts [runs]
import { type Browser, chromium, type Page } from "playwright-core";
import { AUDIT } from "./env";
import { CART_COOKIE, PRODUCT_SLUG } from "./pages";

const RUNS = Number(process.argv[2] ?? 5);
const host = new URL(AUDIT.base).hostname;
const [cartName, cartValue] = CART_COOKIE.split("=");
const LATENCY = Number(process.env.LATENCY ?? 0);
const NEVER = -1;

async function guestPage(browser: Browser, withCart: boolean): Promise<Page> {
	const context = await browser.newContext({
		viewport: { width: 1280, height: 900 },
	});
	if (withCart)
		await context.addCookies([
			{ name: cartName, value: cartValue, domain: host, path: "/" },
		]);
	const page = await context.newPage();
	page.setDefaultTimeout(15_000);
	if (LATENCY > 0) {
		const cdp = await context.newCDPSession(page);
		await cdp.send("Network.enable");
		await cdp.send("Network.emulateNetworkConditions", {
			offline: false,
			latency: LATENCY,
			downloadThroughput: -1,
			uploadThroughput: -1,
		});
	}
	return page;
}

// Clicks `selector` in the page and resolves with the ms until `done()` holds,
// checked on every DOM mutation and animation frame.
function clickUntil(
	page: Page,
	selector: string,
	done: string,
	timeoutMs = 20_000,
): Promise<number> {
	return page.evaluate(
		([selector, done, timeoutMs]) =>
			new Promise<number>((resolve) => {
				const check = new Function(`return (${done})()`) as () => boolean;
				const target = document.querySelector<HTMLElement>(selector);
				if (!target) return resolve(-1);
				const start = performance.now();
				const finish = (ms: number) => {
					observer.disconnect();
					resolve(ms);
				};
				const observer = new MutationObserver(() => {
					if (check()) finish(performance.now() - start);
				});
				observer.observe(document, {
					subtree: true,
					childList: true,
					characterData: true,
					attributes: true,
				});
				const poll = () => {
					if (performance.now() - start > timeoutMs) return finish(-1);
					if (check()) return finish(performance.now() - start);
					requestAnimationFrame(poll);
				};
				target.click();
				requestAnimationFrame(poll);
			}),
		[selector, done, timeoutMs] as const,
	);
}

const badgeIs = (n: number) =>
	`() => document.querySelector('button[aria-label="Shopping cart"] span')?.textContent?.trim() === "${n}"`;

async function addToCart(browser: Browser): Promise<number> {
	const page = await guestPage(browser, false);
	await page.goto(`${AUDIT.base}/en/${PRODUCT_SLUG}`, {
		waitUntil: "networkidle",
	});
	await page.evaluate(() => {
		const button = [...document.querySelectorAll("button")].find((b) =>
			/add to cart/i.test(
				`${b.textContent} ${b.getAttribute("aria-label") ?? ""}`,
			),
		);
		button?.setAttribute("data-timing", "add");
	});
	const ms = await clickUntil(page, '[data-timing="add"]', badgeIs(1));
	await page.context().close();
	return ms;
}

async function increaseQty(browser: Browser): Promise<number> {
	const page = await guestPage(browser, true);
	await page.goto(`${AUDIT.base}/en/checkout`, { waitUntil: "networkidle" });
	const ms = await clickUntil(
		page,
		'button[aria-label="Increase quantity"]',
		`() => [...document.querySelectorAll("main li span")].some((s) => s.textContent?.trim() === "2" && s.classList.contains("tabular-nums"))`,
	);
	await page.context().close();
	return ms;
}

async function navigate(browser: Browser): Promise<[number, number]> {
	const page = await guestPage(browser, false);
	await page.goto(`${AUDIT.base}/en`, { waitUntil: "networkidle" });
	const href = await page.evaluate(() => {
		const link = document.querySelector("main article h3 a");
		link?.setAttribute("data-timing", "nav");
		return link?.getAttribute("href") ?? "";
	});
	const skeleton = page.evaluate(
		() =>
			new Promise<number>((resolve) => {
				const start = performance.now();
				const poll = () => {
					if (document.querySelector("[data-skeleton-page]"))
						return resolve(performance.now() - start);
					if (performance.now() - start > 10_000) return resolve(-1);
					requestAnimationFrame(poll);
				};
				requestAnimationFrame(poll);
			}),
	);
	const content = clickUntil(
		page,
		'[data-timing="nav"]',
		`() => location.pathname === "${href}" && !!document.querySelector("main h1") && !document.querySelector("[data-skeleton-page]")`,
	);
	const [toSkeleton, toContent] = await Promise.all([skeleton, content]);
	await page.context().close();
	return [
		toSkeleton === -1 || toSkeleton > toContent ? NEVER : toSkeleton,
		toContent,
	];
}

const median = (xs: number[]) => {
	const ok = xs.filter((x) => x >= 0).sort((a, b) => a - b);
	return ok.length ? Math.round(ok[Math.floor(ok.length / 2)]) : NEVER;
};
const show = (ms: number) => (ms === NEVER ? "n/a" : `${ms} ms`);

async function main() {
	const browser = await chromium.launch({ executablePath: AUDIT.chrome });
	try {
		await addToCart(browser); // warm-up: first hits compile nothing, but fill caches
		const add: number[] = [];
		const qty: number[] = [];
		const skeleton: number[] = [];
		const content: number[] = [];
		for (let i = 0; i < RUNS; i++) {
			add.push(await addToCart(browser));
			qty.push(await increaseQty(browser));
			const [s, c] = await navigate(browser);
			skeleton.push(s);
			content.push(c);
		}
		console.log(`runs: ${RUNS} (median), added latency ${LATENCY} ms`);
		console.log(`add to cart → badge:        ${show(median(add))}`);
		console.log(`quantity + → new quantity:  ${show(median(qty))}`);
		console.log(`landing → product skeleton: ${show(median(skeleton))}`);
		console.log(`landing → product content:  ${show(median(content))}`);
	} finally {
		await browser.close();
	}
}

// Bun sets import.meta.main; @types/node 20 does not declare it.
if ((import.meta as { main?: boolean }).main) await main();

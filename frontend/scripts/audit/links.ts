// Crawls the audit build signed out and signed in from /en, requests every
// same-origin <a href> once and fails on any 4xx/5xx or broken redirect.
// Also checks that an unknown path renders the styled, translated 404.
// Writes .audit/links.json. Usage: bun scripts/audit/links.ts
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { AUDIT } from "./env";
import { ORDER_SEARCH_MISS, routeTemplate } from "./pages";
import {
	cookieHeader,
	SEEDED_USER,
	seededUserOrders,
	signedInCookie,
} from "./session";

export type LinkResult = {
	url: string;
	signedIn: boolean;
	status: number;
	redirectTo?: string;
	redirectStatus?: number;
	/** False for downloads such as the CSV export. */
	html?: boolean;
	/** Pages that linked here, for fixing dead links. */
	from: string[];
};

const RESULTS = `${AUDIT.outDir}links.json`;
const MAX_PAGES = 600;
const MAX_HOPS = 4;
// /en plus pages only reachable through client-side menus (account menu,
// mini cart) or a typed search, which a plain HTML crawl cannot open.
const SEEDS = [
	"/en",
	"/en/all",
	"/en/checkout",
	"/en/account",
	ORDER_SEARCH_MISS,
];
const ORDER_DETAILS = /^\/en\/account\/orders\/o-[0-9a-z]{12}$/;

const ENTITIES: Record<string, string> = {
	"&amp;": "&",
	"&#x27;": "'",
	"&#39;": "'",
	"&quot;": '"',
};
const decode = (s: string) =>
	s.replace(/&amp;|&#x27;|&#39;|&quot;/g, (m) => ENTITIES[m]);

function hrefs(html: string): string[] {
	return [...html.matchAll(/<a\b[^>]*?\shref="([^"]*)"/g)].map((m) =>
		decode(m[1]),
	);
}

// Same-origin page path, or null for mailto:, external and asset links.
function internalPath(href: string, page: string): string | null {
	if (/^(mailto|tel|javascript):/i.test(href)) return null;
	const url = new URL(href, AUDIT.base + page);
	if (url.origin !== AUDIT.base) return null;
	return url.pathname + url.search;
}

async function get(path: string, cookie: string) {
	return fetch(AUDIT.base + path, {
		redirect: "manual",
		headers: cookie ? { cookie } : {},
	});
}

// Follows redirects to their end; returns the final path and status.
async function resolveRedirect(location: string, from: string, cookie: string) {
	let path = internalPath(location, from) ?? location;
	for (let hop = 0; hop < MAX_HOPS; hop++) {
		const res = await get(path, cookie);
		await res.body?.cancel();
		const next = res.headers.get("location");
		if (res.status < 300 || res.status >= 400 || !next)
			return { path, status: res.status };
		path = internalPath(next, path) ?? next;
	}
	return { path, status: 0 };
}

async function crawl(signedIn: boolean, cookie: string) {
	const seen = new Map<string, LinkResult>();
	const queue = [...SEEDS];
	for (const url of SEEDS)
		seen.set(url, { url, signedIn, status: 0, from: [] });
	while (queue.length && seen.size <= MAX_PAGES) {
		const batch = queue.splice(0, 8);
		await Promise.all(
			batch.map(async (path) => {
				const result = seen.get(path) as LinkResult;
				const res = await get(path, cookie);
				result.status = res.status;
				const location = res.headers.get("location");
				if (location) {
					await res.body?.cancel();
					const end = await resolveRedirect(location, path, cookie);
					result.redirectTo = end.path;
					result.redirectStatus = end.status;
					return;
				}
				const type = res.headers.get("content-type") ?? "";
				result.html = type.includes("text/html");
				if (!result.html) {
					await res.body?.cancel();
					return;
				}
				for (const href of hrefs(await res.text())) {
					const link = internalPath(href, path);
					if (!link) continue;
					const known = seen.get(link);
					if (known) {
						if (!known.from.includes(path)) known.from.push(path);
						continue;
					}
					seen.set(link, { url: link, signedIn, status: 0, from: [path] });
					queue.push(link);
				}
			}),
		);
	}
	return [...seen.values()];
}

const failed = (r: LinkResult) =>
	r.status === 0 ||
	r.status >= 400 ||
	(r.redirectTo !== undefined && r.redirectStatus !== 200);

// In a browser: notFound() thrown outside a Suspense boundary makes Next
// send its error shell, and the client renders the layout (header, footer)
// around [lang]/not-found.tsx. Raw HTML would not show them.
async function checkNotFoundPage(): Promise<string[]> {
	const browser = await chromium.launch({ executablePath: AUDIT.chrome });
	try {
		const page = await browser.newPage();
		const res = await page.goto(`${AUDIT.base}/en/no-such-page/at-all`);
		await page.waitForLoadState("networkidle");
		const problems: string[] = [];
		if (res?.status() !== 404)
			problems.push(`404 page answered ${res?.status()}`);
		if ((await page.locator("header").count()) === 0)
			problems.push("404 page has no site header");
		if ((await page.locator("footer").count()) === 0)
			problems.push("404 page has no site footer");
		if (
			(await page.getByRole("link", { name: "Continue browsing" }).count()) ===
			0
		)
			problems.push("404 page lacks its translated copy");
		return problems;
	} finally {
		await browser.close();
	}
}

/** Paths for the mobile pass: one per route, with how they were crawled. */
export function crawledPaths(): { path: string; signedIn: boolean }[] {
	const results: LinkResult[] = JSON.parse(readFileSync(RESULTS, "utf8"));
	const picked = new Map<string, { path: string; signedIn: boolean }>();
	// Plain paths first, so a route is shown without search parameters.
	const plainFirst = [...results].sort(
		(a, b) => Number(a.url.includes("?")) - Number(b.url.includes("?")),
	);
	for (const r of plainFirst) {
		if (r.status !== 200 || !r.html) continue;
		const key = `${r.signedIn}|${routeTemplate(r.url)}`;
		if (!picked.has(key))
			picked.set(key, { path: r.url, signedIn: r.signedIn });
	}
	return [...picked.values()];
}

// The details pages are found through the orders list's links; none crawled
// means the list stopped linking them.
const orderDetailsCrawled = (results: LinkResult[]) =>
	results.some(
		(r) => r.signedIn && r.status === 200 && ORDER_DETAILS.test(r.url),
	);

async function main() {
	mkdirSync(AUDIT.outDir, { recursive: true });
	seededUserOrders();
	const cookie = cookieHeader(await signedInCookie(SEEDED_USER));
	const results = [...(await crawl(false, "")), ...(await crawl(true, cookie))];
	writeFileSync(RESULTS, JSON.stringify(results, null, 2));
	const detailsOk = orderDetailsCrawled(results);
	if (!detailsOk) console.log("FAIL no order details page was crawled");

	const bad = results.filter(failed);
	for (const r of bad) {
		const where = r.signedIn ? "signed in" : "signed out";
		const redirect = r.redirectTo
			? ` -> ${r.redirectTo} ${r.redirectStatus}`
			: "";
		console.log(
			`FAIL ${r.status}${redirect} ${r.url} (${where}; from ${r.from.slice(0, 3).join(", ")})`,
		);
	}
	const notFound = await checkNotFoundPage();
	for (const p of notFound) console.log(`FAIL ${p}`);
	console.log(
		`links: ${results.length} checked, ${bad.length} failed; 404 page: ${notFound.length ? "FAIL" : "ok"}`,
	);
	if (bad.length || notFound.length || !detailsOk) process.exitCode = 1;
}

// Bun sets import.meta.main; @types/node 20 does not declare it.
if ((import.meta as { main?: boolean }).main) await main();

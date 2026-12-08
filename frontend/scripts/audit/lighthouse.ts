// Runs Lighthouse (bunx, installed Chrome) on every audited page in mobile
// and desktop modes, writes JSON reports to .audit/ and prints scores against
// the targets. Exits 1 on any miss not listed in ACCEPTED_MISSES.
// Usage: bun scripts/audit/lighthouse.ts [page-name ...]
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import { AUDIT } from "./env";
import { type AuditPage, CART_COOKIE, LIGHTHOUSE_PAGES } from "./pages";
import { cookieHeader, SEEDED_USER, signedInCookie } from "./session";

type Mode = "mobile" | "desktop";
type Category = "accessibility" | "best-practices" | "seo" | "performance";

type Report = {
	categories: Record<
		string,
		{ score: number | null; auditRefs: { id: string; weight: number }[] }
	>;
	audits: Record<
		string,
		{
			score: number | null;
			title: string;
			details?: { items?: Record<string, unknown>[] };
		}
	>;
};

/**
 * Misses the spec accepts: caused only by Stripe.js or the Turnstile widget
 * failing with the audit's fake keys. A category miss is accepted only when
 * every failing audit in it is listed here for that page.
 */
export const ACCEPTED_MISSES: {
	page: string;
	category: Category;
	audits: string[];
	/** Every item the audit lists must mention one of these hosts. */
	hosts: string[];
	reason: string;
}[] = [
	{
		page: "payment",
		category: "best-practices",
		audits: ["third-party-cookies", "inspector-issues", "errors-in-console"],
		hosts: ["stripe.com"],
		reason:
			"Stripe.js with the fake pk_test key: m.stripe.com sets a third-party cookie (and its inspector issue) and api.stripe.com answers 401.",
	},
];

function target(page: AuditPage, mode: Mode, category: Category) {
	switch (category) {
		case "accessibility":
			return 1;
		case "best-practices":
			return 0.95;
		case "seo":
			return page.public ? 0.95 : null;
		case "performance":
			if (!page.perf) return null;
			return mode === "mobile" ? 0.9 : 0.95;
	}
}

function categories(page: AuditPage): Category[] {
	return page.perf
		? ["performance", "accessibility", "best-practices", "seo"]
		: ["accessibility", "best-practices"];
}

function runLighthouse(page: AuditPage, mode: Mode, cookie: string): Report {
	const out = `${AUDIT.outDir}lh-${page.name}-${mode}.json`;
	const args = [
		"lighthouse",
		AUDIT.base + page.path,
		`--chrome-path=${AUDIT.chrome}`,
		"--output=json",
		`--output-path=${out}`,
		"--chrome-flags=--headless=new",
		`--only-categories=${categories(page).join(",")}`,
		"--quiet",
	];
	if (mode === "desktop") args.push("--preset=desktop");
	if (cookie)
		args.push(`--extra-headers=${JSON.stringify({ Cookie: cookie })}`);
	const run = spawnSync("bunx", args, { stdio: "inherit" });
	if (run.status !== 0)
		throw new Error(`lighthouse failed on ${page.name} ${mode}`);
	return JSON.parse(readFileSync(out, "utf8"));
}

function failingAudits(report: Report, category: Category): string[] {
	return report.categories[category].auditRefs
		.filter((ref) => ref.weight > 0)
		.filter((ref) => {
			const score = report.audits[ref.id]?.score;
			return score !== null && score !== undefined && score < 1;
		})
		.map((ref) => ref.id);
}

// Accepted only when each failing audit is listed and every item it reports
// comes from a listed third-party host, so a new error of ours still fails.
function accepted(
	report: Report,
	page: AuditPage,
	category: Category,
	failing: string[],
) {
	const rules = ACCEPTED_MISSES.filter(
		(m) => m.page === page.name && m.category === category,
	);
	return (
		failing.length > 0 &&
		failing.every((id) => {
			const rule = rules.find((m) => m.audits.includes(id));
			if (!rule) return false;
			const items = report.audits[id]?.details?.items ?? [];
			return items.every((item) =>
				rule.hosts.some((h) => JSON.stringify(item).includes(h)),
			);
		})
	);
}

const pct = (score: number | null) =>
	score === null ? "  -" : String(Math.round(score * 100)).padStart(3);

async function main() {
	mkdirSync(AUDIT.outDir, { recursive: true });
	const only = process.argv.slice(2);
	const session = cookieHeader(await signedInCookie(SEEDED_USER));
	const pages = LIGHTHOUSE_PAGES.filter(
		(p) => !only.length || only.includes(p.name),
	);
	const rows: string[] = [];
	let misses = 0;
	for (const page of pages) {
		const cookie = [page.signedIn && session, page.cart && CART_COOKIE]
			.filter(Boolean)
			.join("; ");
		for (const mode of ["mobile", "desktop"] as const) {
			const report = runLighthouse(page, mode, cookie);
			const cells: string[] = [];
			for (const category of [
				"performance",
				"accessibility",
				"best-practices",
				"seo",
			] as const) {
				const score = report.categories[category]?.score ?? null;
				const want = target(page, mode, category);
				let mark = "";
				if (want !== null && score !== null && score < want) {
					const failing = failingAudits(report, category);
					if (accepted(report, page, category, failing)) mark = "~";
					else {
						mark = "!";
						misses++;
					}
					console.log(
						`${mark === "~" ? "ACCEPTED" : "MISS"} ${page.name} ${mode} ${category} ${pct(score)}: ${failing.join(", ")}`,
					);
				}
				cells.push(`${pct(score)}${mark || " "}`);
			}
			rows.push(`| ${page.name} | ${mode} | ${cells.join(" | ")} |`);
		}
	}
	console.log("\n| Page | Mode | Perf | A11y | BP | SEO |");
	console.log("|---|---|---|---|---|---|");
	for (const r of rows) console.log(r);
	console.log(`\nlighthouse: ${misses} miss(es); ! = miss, ~ = accepted`);
	if (misses) process.exitCode = 1;
}

// Bun sets import.meta.main; @types/node 20 does not declare it.
if ((import.meta as { main?: boolean }).main) await main();

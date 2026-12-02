// Only same-site paths under the visitor's locale: blocks open redirects
// (`//evil.com`, `/en/\evil.com`, absolute URLs).
export function safeNext(lang: string, next: string | null | undefined) {
	const fallback = `/${lang}/account`;
	if (!next?.startsWith(`/${lang}/`)) return fallback;
	if (next.includes("//") || next.includes("\\")) return fallback;
	return next;
}

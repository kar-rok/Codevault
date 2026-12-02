import { type NextRequest, NextResponse } from "next/server";
import { locales } from "@/i18n/dictionaries";

const defaultLocale = locales[0];
export const PATH_HEADER = "x-pathname";

// Only `en` exists, so no Accept-Language negotiation is needed yet.
export function proxy(request: NextRequest) {
	const { pathname } = request.nextUrl;
	const localized = locales.some(
		(l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`),
	);
	if (localized) {
		if (!pathname.includes("/account")) return undefined;
		// Layouts can't read the URL: hand the account guard its `next`.
		const headers = new Headers(request.headers);
		headers.set(PATH_HEADER, pathname + request.nextUrl.search);
		return NextResponse.next({ request: { headers } });
	}

	const url = request.nextUrl.clone();
	url.pathname = `/${defaultLocale}${pathname === "/" ? "" : pathname}`;
	return NextResponse.redirect(url);
}

export const config = {
	matcher: ["/((?!_next|api|.*\\..*).*)"],
};

import { type NextRequest, NextResponse } from "next/server";
import { locales } from "@/i18n/dictionaries";

const defaultLocale = locales[0];

// Only `en` exists, so no Accept-Language negotiation is needed yet.
export function proxy(request: NextRequest) {
	const { pathname } = request.nextUrl;
	const localized = locales.some(
		(l) => pathname === `/${l}` || pathname.startsWith(`/${l}/`),
	);
	if (localized) return undefined;

	const url = request.nextUrl.clone();
	url.pathname = `/${defaultLocale}${pathname === "/" ? "" : pathname}`;
	return NextResponse.redirect(url);
}

export const config = {
	matcher: ["/((?!_next|api|.*\\..*).*)"],
};

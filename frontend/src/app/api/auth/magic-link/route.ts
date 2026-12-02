import { NextResponse } from "next/server";
import { hasLocale } from "@/i18n/dictionaries";
import { safeNext } from "@/lib/auth/next-path";
import { requestMagicLink } from "@/lib/auth/store";

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function POST(req: Request) {
	const data = await req.formData();
	const lang = String(data.get("lang") ?? "");
	if (!hasLocale(lang))
		return new NextResponse("unknown lang", { status: 400 });
	const email = String(data.get("email") ?? "").trim();
	if (email.length > 254 || !EMAIL.test(email)) {
		return NextResponse.redirect(
			new URL(`/${lang}/login?error=email`, req.url),
			303,
		);
	}
	// TODO(auth): verify Turnstile token before sending.
	const next = safeNext(lang, String(data.get("next") ?? ""));
	requestMagicLink(email, next, new URL(req.url).origin);
	// Same response whether or not the email "exists" (no enumeration).
	return NextResponse.redirect(new URL(`/${lang}/login/check`, req.url), 303);
}

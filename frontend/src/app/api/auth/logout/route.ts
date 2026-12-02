import { NextResponse } from "next/server";
import { hasLocale } from "@/i18n/dictionaries";
import { dropSession, SESSION_COOKIE } from "@/lib/auth/store";

export async function POST(req: Request) {
	const data = await req.formData();
	const raw = String(data.get("lang") ?? "");
	const lang = hasLocale(raw) ? raw : "en";
	const id = req.headers
		.get("cookie")
		?.split(/;\s*/)
		.find((c) => c.startsWith(`${SESSION_COOKIE}=`))
		?.slice(SESSION_COOKIE.length + 1);
	dropSession(id);
	const res = NextResponse.redirect(new URL(`/${lang}`, req.url), 303);
	res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
	return res;
}

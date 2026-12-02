import { NextResponse } from "next/server";
import { consumeMagicLink, SESSION_COOKIE } from "@/lib/auth/store";

export async function GET(req: Request) {
	const token = new URL(req.url).searchParams.get("token") ?? "";
	const result = token ? consumeMagicLink(token) : null;
	if (!result) {
		return NextResponse.redirect(new URL("/en/login?error=link", req.url), 303);
	}
	const res = NextResponse.redirect(new URL(result.next, req.url), 303);
	res.cookies.set(SESSION_COOKIE, result.sessionId, {
		httpOnly: true,
		sameSite: "lax",
		path: "/",
		secure: process.env.NODE_ENV === "production",
	});
	return res;
}

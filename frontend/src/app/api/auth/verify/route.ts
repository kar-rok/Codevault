import { NextResponse } from "next/server";
import {
	consumeMagicLink,
	lookupSession,
	SESSION_COOKIE,
} from "@/lib/auth/store";
import { mergeGuestCart } from "@/lib/cart";
import { CART_COOKIE } from "@/lib/cart/line";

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
	// The guest cart moves into the account cart.
	const user = lookupSession(result.sessionId);
	const guest = readCookie(req, CART_COOKIE);
	if (user && guest) {
		mergeGuestCart(user.username, guest);
		res.cookies.delete(CART_COOKIE);
	}
	return res;
}

function readCookie(req: Request, name: string): string | undefined {
	for (const part of (req.headers.get("cookie") ?? "").split(";")) {
		const [k, ...v] = part.trim().split("=");
		if (k === name) {
			try {
				return decodeURIComponent(v.join("="));
			} catch {
				return undefined;
			}
		}
	}
	return undefined;
}

import "server-only";
import { cookies } from "next/headers";
import { lookupSession, SESSION_COOKIE } from "./store";

export { SESSION_COOKIE };

export async function getSession() {
	return lookupSession((await cookies()).get(SESSION_COOKIE)?.value);
}

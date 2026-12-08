"use server";

import { refresh } from "next/cache";
import { headers } from "next/headers";
import { getAuth } from "@/lib/auth/auth";
import { getSession } from "@/lib/auth/session";

const ACCOUNT_ID = /^[A-Za-z0-9_-]{1,64}$/;

// Better Auth only unlinks an account of the signed-in user, and refuses
// demo users through the demo guard. The row shows unlinked at once;
// refresh() re-renders the connected apps page.
export async function unlinkProviderAction(
	form: FormData,
): Promise<{ ok: boolean }> {
	if (!(await getSession())) return { ok: false };
	const accountId = form.get("accountId");
	if (typeof accountId !== "string" || !ACCOUNT_ID.test(accountId))
		return { ok: false };
	try {
		await getAuth().api.unlinkAccount({
			body: { accountId },
			headers: await headers(),
		});
	} catch (err) {
		console.error(
			"[account] unlink failed:",
			err instanceof Error ? err.message : "unknown error",
		);
		return { ok: false };
	}
	refresh();
	return { ok: true };
}

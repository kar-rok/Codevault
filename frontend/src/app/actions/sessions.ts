"use server";

import { refresh } from "next/cache";
import { revokeDevice } from "@/lib/auth/devices";

const DEVICE_ID = /^[A-Za-z0-9_-]{1,64}$/;

// The list hides the row at once; refresh() re-renders the login history.
export async function revokeDeviceAction(
	form: FormData,
): Promise<{ ok: boolean }> {
	const id = form.get("id");
	if (typeof id !== "string" || !DEVICE_ID.test(id)) return { ok: false };
	try {
		if (!(await revokeDevice(id))) return { ok: false };
	} catch (err) {
		console.error(
			"[account] revoke failed:",
			err instanceof Error ? err.message : "unknown error",
		);
		return { ok: false };
	}
	refresh();
	return { ok: true };
}

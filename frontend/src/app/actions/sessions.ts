"use server";

import { revalidatePath } from "next/cache";
import { revokeDevice } from "@/lib/auth/devices";

const DEVICE_ID = /^[A-Za-z0-9_-]{1,64}$/;

export async function revokeDeviceAction(form: FormData): Promise<void> {
	const id = form.get("id");
	if (typeof id !== "string" || !DEVICE_ID.test(id)) return;
	if (await revokeDevice(id))
		revalidatePath("/[lang]/account/login-history", "page");
}

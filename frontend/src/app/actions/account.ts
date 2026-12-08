"use server";

import { refresh, revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { hasLocale } from "@/i18n/dictionaries";
import {
	closeTicket,
	createTicket,
	replyToTicket,
	type WriteError,
} from "@/lib/account/support";
import { hasControlChars } from "@/lib/account/text";
import { type RedeemResult, redeem } from "@/lib/account/wallet";
import { getAuth } from "@/lib/auth/auth";
import { getSession } from "@/lib/auth/session";

// A "use server" file may only export async functions (and types).
// Every action checks the session itself: the backend and Better Auth refuse
// anonymous calls too, but a signed-out request should never reach them.
// refresh() re-renders only the page the action ran on (with the header,
// which shows the name and balance).
const NAME_MAX = 64;

const text = (form: FormData, key: string) => {
	const v = form.get(key);
	return typeof v === "string" ? v : "";
};
const langOf = (form: FormData) => {
	const lang = text(form, "lang");
	return hasLocale(lang) ? lang : "en";
};

export type NameState = { ok?: boolean; error?: "invalid" | "failed" };

export async function updateNameAction(
	_prev: NameState,
	form: FormData,
): Promise<NameState> {
	if (!(await getSession())) return { error: "failed" };
	const name = text(form, "name").trim();
	if (!name || name.length > NAME_MAX || hasControlChars(name))
		return { error: "invalid" };
	try {
		await getAuth().api.updateUser({
			body: { name },
			headers: await headers(),
		});
	} catch (err) {
		console.error(
			"[account] name update failed:",
			err instanceof Error ? err.message : "unknown error",
		);
		return { error: "failed" };
	}
	refresh();
	return { ok: true };
}

export type RedeemState = RedeemResult | null;

export async function redeemAction(
	_prev: RedeemState,
	form: FormData,
): Promise<RedeemState> {
	if (!(await getSession())) return { ok: false, error: "failed" };
	const res = await redeem(text(form, "code"));
	if (res.ok) refresh();
	return res;
}

export type TicketState = { error?: WriteError };

export async function createTicketAction(
	_prev: TicketState,
	form: FormData,
): Promise<TicketState> {
	if (!(await getSession())) return { error: "failed" };
	const res = await createTicket(
		text(form, "subject").trim(),
		text(form, "body").trim(),
	);
	if (!res.ok) return { error: res.error };
	// The new ticket opens next; the list is stale for a later visit.
	revalidatePath("/[lang]/account/tickets", "page");
	redirect(`/${langOf(form)}/account/tickets/${res.id}`);
}

export async function replyTicketAction(
	_prev: TicketState,
	form: FormData,
): Promise<TicketState> {
	if (!(await getSession())) return { error: "failed" };
	const res = await replyToTicket(text(form, "id"), text(form, "body").trim());
	if (!res.ok) return { error: res.error };
	refresh();
	return {};
}

export async function closeTicketAction(
	_prev: TicketState,
	form: FormData,
): Promise<TicketState> {
	if (!(await getSession())) return { error: "failed" };
	const res = await closeTicket(text(form, "id"));
	if (!res.ok) return { error: res.error };
	refresh();
	return {};
}

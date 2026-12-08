import { Resend } from "resend";
import { type AuthEnv, authEnv } from "@/lib/auth/auth-env";
import { isDemoEmail } from "@/lib/auth/demo-account";
import { formatEur } from "@/lib/catalog/format";
import { METHODS } from "@/lib/checkout/fees";
import type { OrderView } from "./backend";

type Sender = Pick<Resend, "emails">;
type Mail = { subject: string; text: string; html: string };

const escapeHtml = (s: string) =>
	s
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");

const paragraphs = (lines: string[]) =>
	lines.map((l) => `<p>${escapeHtml(l)}</p>`).join("\n");

function confirmation(order: OrderView): Mail {
	const method =
		METHODS.find((m) => m.id === order.method)?.label ?? order.method;
	const items = order.items.map(
		(i) => `${i.qty} × ${i.name} (${i.vendor}) ${formatEur(i.unitCents)}`,
	);
	const discount =
		order.discountCents > 0
			? [`Discount ${order.discountCode}: −${formatEur(order.discountCents)}`]
			: [];
	const lines = [
		`Thank you for your purchase. Order ${order.id}:`,
		...items,
		...discount,
		`Total ${formatEur(order.totalCents)}, paid with ${method}.`,
	];
	return {
		subject: "Purchase confirmation",
		text: lines.join("\n"),
		html: paragraphs(lines),
	};
}

function keysReady(order: OrderView, link: string): Mail {
	const intro = `Your order ${order.id} is ready. Your keys are here:`;
	const outro = "Keep this link private: anyone with it can see your keys.";
	return {
		subject: "Your keys are ready",
		text: `${intro}\n\n${link}\n\n${outro}`,
		html: `${paragraphs([intro])}\n<p><a href="${escapeHtml(link)}">${escapeHtml(link)}</a></p>\n${paragraphs([outro])}`,
	};
}

// Without a Resend key (dev) the emails are printed, like the magic link.
// Demo addresses cannot receive mail and get none.
async function deliver(
	order: OrderView,
	mail: Mail,
	env: AuthEnv,
	sender: (key: string) => Sender,
) {
	if (!env.resendApiKey) {
		console.info(
			`[email] to ${order.email}: ${mail.subject} — ${mail.text.replaceAll("\n", " ")}`,
		);
		return;
	}
	if (isDemoEmail(order.email)) return;
	try {
		const { error } = await sender(env.resendApiKey).emails.send({
			from: env.emailFrom,
			to: order.email,
			...mail,
		});
		if (!error) return;
	} catch {
		// Logged below; the error may quote the address.
	}
	console.error("[email] purchase email failed", order.id);
}

// The purchase confirmation and the keys link. Never throws: a failed email
// must not undo a paid order.
export async function sendPurchaseEmails(
	order: OrderView,
	token: string,
	origin: string,
	lang: string,
	env: AuthEnv = authEnv(process.env),
	sender: (key: string) => Sender = (key) => new Resend(key),
): Promise<void> {
	const link = `${origin}/${lang}/keys/${token}`;
	await deliver(order, confirmation(order), env, sender);
	await deliver(order, keysReady(order, link), env, sender);
}

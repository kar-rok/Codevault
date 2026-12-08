"use client";

import { useActionState } from "react";
import {
	closeTicketAction,
	createTicketAction,
	replyTicketAction,
	type TicketState,
} from "@/app/actions/account";
import { Button } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";

type Labels = Dictionary["account"];

const field =
	"rounded-control border border-white/30 bg-bg-2 px-3 py-2 text-sm text-foreground";

function ErrorText({ t, state }: { t: Labels; state: TicketState }) {
	if (!state.error) return null;
	return (
		<p
			role="alert"
			className="rounded-control bg-danger/15 p-3 text-sm text-danger"
		>
			{t.ticketErrors[state.error]}
		</p>
	);
}

export function NewTicketForm({ t, lang }: { t: Labels; lang: string }) {
	const [state, action, pending] = useActionState(createTicketAction, {});
	return (
		<form action={action} className="flex max-w-2xl flex-col gap-3">
			<ErrorText t={t} state={state} />
			<input type="hidden" name="lang" value={lang} />
			<label className="flex flex-col gap-1 text-xs text-muted">
				{t.subject}
				<input name="subject" required maxLength={120} className={field} />
			</label>
			<label className="flex flex-col gap-1 text-xs text-muted">
				{t.message}
				<textarea
					name="body"
					required
					maxLength={4000}
					rows={5}
					className={field}
				/>
			</label>
			<Button type="submit" disabled={pending} className="self-start">
				{t.send}
			</Button>
		</form>
	);
}

export function ReplyForm({ t, id }: { t: Labels; id: string }) {
	const [state, action, pending] = useActionState(replyTicketAction, {});
	return (
		<form action={action} className="flex flex-col gap-3">
			<ErrorText t={t} state={state} />
			<input type="hidden" name="id" value={id} />
			<label className="flex flex-col gap-1 text-xs text-muted">
				{t.reply}
				<textarea
					name="body"
					required
					maxLength={4000}
					rows={4}
					className={field}
				/>
			</label>
			<Button type="submit" disabled={pending} className="self-start">
				{t.send}
			</Button>
		</form>
	);
}

export function CloseTicketButton({ t, id }: { t: Labels; id: string }) {
	const [state, action, pending] = useActionState(closeTicketAction, {});
	return (
		<form action={action} className="flex flex-col items-end gap-2">
			<ErrorText t={t} state={state} />
			<input type="hidden" name="id" value={id} />
			<Button type="submit" variant="outline" size="sm" disabled={pending}>
				{t.closeTicket}
			</Button>
		</form>
	);
}

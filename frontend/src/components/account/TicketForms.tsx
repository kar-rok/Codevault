"use client";

import { useActionState, useOptimistic } from "react";
import {
	closeTicketAction,
	createTicketAction,
	replyTicketAction,
	type TicketState,
} from "@/app/actions/account";
import { Button } from "@/components/ui/Button";
import { PendingLabel } from "@/components/ui/PendingLabel";
import type { Dictionary } from "@/i18n/dictionaries";
import type { MessageView } from "@/lib/account/support";
import { utcDate } from "./TransactionTable";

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
				<PendingLabel
					pending={pending}
					label={t.send}
					pendingLabel={t.sending}
				/>
			</Button>
		</form>
	);
}

// Bodies render as text (React escapes them); whitespace-pre-wrap keeps the
// writer's line breaks without any markup. A reply shows at the end at once
// and goes away again if the server refuses it.
export function TicketThread({
	t,
	id,
	messages,
	closed,
}: {
	t: Labels;
	id: string;
	messages: MessageView[];
	closed: boolean;
}) {
	const [shown, append] = useOptimistic(messages, (list, body: string) => [
		...list,
		{ author: "user" as const, body, createdAt: new Date().toISOString() },
	]);
	return (
		<>
			<ol className="mb-6 flex max-w-3xl flex-col gap-3">
				{shown.map((m, i) => (
					<li
						// Messages have no id; the thread order never changes.
						// biome-ignore lint/suspicious/noArrayIndexKey: append-only thread.
						key={i}
						className={`rounded-control p-4 ${
							m.author === "support" ? "bg-primary/15" : "bg-card"
						}`}
					>
						<p className="mb-2 text-xs text-muted">
							<b>{m.author === "support" ? t.supportTeam : t.you}</b> ·{" "}
							{utcDate(m.createdAt)}
						</p>
						<p className="whitespace-pre-wrap break-words text-sm">{m.body}</p>
					</li>
				))}
			</ol>
			<div className="max-w-3xl">
				{closed ? (
					<p className="rounded-control bg-surface-2 p-3 text-sm">
						{t.ticketClosed}
					</p>
				) : (
					<div className="flex flex-col gap-4">
						<ReplyForm t={t} id={id} onSend={append} />
						<CloseTicketButton t={t} id={id} />
					</div>
				)}
			</div>
		</>
	);
}

export function ReplyForm({
	t,
	id,
	onSend,
}: {
	t: Labels;
	id: string;
	/** Shows the reply before the server confirms it. */
	onSend?: (body: string) => void;
}) {
	const [state, action, pending] = useActionState(
		(prev: TicketState, form: FormData) => {
			const body = String(form.get("body") ?? "").trim();
			if (body) onSend?.(body);
			return replyTicketAction(prev, form);
		},
		{},
	);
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
				<PendingLabel
					pending={pending}
					label={t.send}
					pendingLabel={t.sending}
				/>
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
			<Button
				type="submit"
				variant="outline"
				size="sm"
				disabled={pending}
				aria-busy={pending}
			>
				{t.closeTicket}
			</Button>
		</form>
	);
}

"use client";

import { useActionState } from "react";
import { type RedeemState, redeemAction } from "@/app/actions/account";
import type { Dictionary } from "@/i18n/dictionaries";
import { formatEur } from "@/lib/catalog/format";

type Labels = Dictionary["account"];

function message(t: Labels, state: RedeemState) {
	if (!state) return null;
	if (state.ok)
		return t.redeemSuccess
			.replace("{amount}", formatEur(state.creditedCents))
			.replace("{balance}", formatEur(state.balanceCents));
	if (state.error === "invalid") return t.redeemInvalid;
	if (state.error === "limited") return t.redeemLimited;
	return t.actionFailed;
}

export function RedeemForm({ t }: { t: Labels }) {
	const [state, action, pending] = useActionState(redeemAction, null);
	const text = message(t, state);
	return (
		<form action={action} className="flex w-full max-w-md flex-col gap-4">
			{text && (
				<p
					role={state?.ok ? "status" : "alert"}
					className={`rounded-control p-3 text-sm ${
						state?.ok ? "bg-success/15" : "bg-danger/15 text-danger"
					}`}
				>
					{text}
				</p>
			)}
			<label
				htmlFor="gift-code"
				className="text-xs font-bold uppercase text-muted"
			>
				{t.redeemCode}
			</label>
			<input
				id="gift-code"
				name="code"
				required
				maxLength={64}
				autoComplete="off"
				className="h-11 rounded-control border border-white/30 bg-bg-2 px-3"
			/>
			<button
				type="submit"
				disabled={pending}
				className="h-11 rounded-control bg-primary text-sm font-bold text-primary-foreground disabled:opacity-60"
			>
				{t.apply}
			</button>
		</form>
	);
}

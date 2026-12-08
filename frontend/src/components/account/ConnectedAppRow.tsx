"use client";

import { startTransition, useOptimistic, useState } from "react";
import { unlinkProviderAction } from "@/app/actions/connected-apps";
import { Button } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import type { OAuthProvider } from "@/lib/auth/auth-env";
import { ConnectProviderButton } from "./ConnectProviderButton";

type ConnectedAppRowProps = {
	provider: OAuthProvider;
	name: string;
	/** The linked account's row id; null when not linked. */
	accountId: string | null;
	t: Dictionary["account"];
	callbackURL: string;
	demo: boolean;
};

// Disconnecting shows the provider unlinked at once and relinks it if the
// server refuses.
export function ConnectedAppRow({
	provider,
	name,
	accountId,
	t,
	callbackURL,
	demo,
}: ConnectedAppRowProps) {
	const [linked, setLinked] = useOptimistic(accountId);
	const [failed, setFailed] = useState(false);

	function unlink(id: string) {
		startTransition(async () => {
			setLinked(null);
			const form = new FormData();
			form.set("accountId", id);
			const { ok } = await unlinkProviderAction(form).catch(() => ({
				ok: false,
			}));
			startTransition(() => setFailed(!ok));
		});
	}

	return (
		<li
			aria-label={name}
			className="flex flex-wrap items-center justify-between gap-4 rounded-control bg-card px-5 py-4"
		>
			<div>
				<p className="font-bold">{name}</p>
				{linked && <p className="text-xs text-success">{t.connected}</p>}
				{failed && (
					<p role="alert" className="text-xs text-danger">
						{t.actionFailed}
					</p>
				)}
			</div>
			{linked ? (
				<Button
					variant="outline"
					size="sm"
					aria-label={`${t.disconnect} ${name}`}
					onClick={() => unlink(linked)}
				>
					{t.disconnect}
				</Button>
			) : (
				<ConnectProviderButton
					provider={provider}
					name={name}
					label={t.connect}
					callbackURL={callbackURL}
					disabled={demo}
				/>
			)}
		</li>
	);
}

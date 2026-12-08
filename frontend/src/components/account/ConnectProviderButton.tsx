"use client";

import { useState } from "react";
import { Button } from "@/components/ui/Button";
import { authClient } from "@/lib/auth/auth-client";
import type { OAuthProvider } from "@/lib/auth/auth-env";

// Linking leaves for the provider's page and comes back to callbackURL.
export function ConnectProviderButton({
	provider,
	name,
	label,
	callbackURL,
	disabled,
}: {
	provider: OAuthProvider;
	name: string;
	label: string;
	callbackURL: string;
	disabled?: boolean;
}) {
	const [pending, setPending] = useState(false);
	async function connect() {
		setPending(true);
		const { error } = await authClient.linkSocial({ provider, callbackURL });
		if (error) setPending(false);
	}
	return (
		<Button
			type="button"
			variant="outline"
			size="sm"
			disabled={disabled || pending}
			onClick={connect}
			aria-label={`${label} ${name}`}
		>
			{label}
		</Button>
	);
}

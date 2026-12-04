"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import Script from "next/script";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth/auth-client";
import { isDemoEmail } from "@/lib/auth/demo-account";
import { safeNext } from "@/lib/auth/next-path";

type Props = {
	labels: Dictionary["auth"];
	lang: string;
	mode: "login" | "register";
	next?: string;
	error?: "email" | "link";
	turnstileSiteKey: string;
};

type FormError = "email" | "link" | "send";

type Turnstile = {
	render: (el: HTMLElement, opts: { sitekey: string }) => string | undefined;
	reset: (widgetId: string) => void;
	remove: (widgetId: string) => void;
};

declare global {
	interface Window {
		turnstile?: Turnstile;
	}
}

// TODO(auth): wire OAuth providers through Better Auth social sign-in.
const PROVIDERS = ["Google", "Discord", "Steam", "Apple"];

export function LoginForm({
	labels,
	lang,
	mode,
	next,
	error: initialError,
	turnstileSiteKey,
}: Props) {
	const register = mode === "register";
	const router = useRouter();
	const [error, setError] = useState<FormError | undefined>(initialError);
	const [pending, setPending] = useState(false);
	const widgetBox = useRef<HTMLDivElement>(null);
	const widgetId = useRef<string | undefined>(undefined);
	const [scriptReady, setScriptReady] = useState(false);

	// Explicit render: implicit rendering only scans the page when the script
	// first loads, so a form reached by client-side navigation stayed empty.
	// One effect owns render and remove, so Strict Mode's re-run leaves exactly
	// one widget (next/script's onReady only fires once per mount).
	useEffect(() => {
		const box = widgetBox.current;
		if (!scriptReady || !window.turnstile || !box) return;
		const id = window.turnstile.render(box, { sitekey: turnstileSiteKey });
		widgetId.current = id;
		return () => {
			if (id) window.turnstile?.remove(id);
			widgetId.current = undefined;
		};
	}, [scriptReady, turnstileSiteKey]);

	async function signIn(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setPending(true);
		const data = new FormData(event.currentTarget);
		const email = String(data.get("email") ?? "").trim();
		const headers = {
			"x-captcha-response": String(data.get("cf-turnstile-response") ?? ""),
		};
		const done = isDemoEmail(email)
			? await signInAsDemo(headers)
			: await sendMagicLink(email, headers);
		if (done) return;
		if (widgetId.current) window.turnstile?.reset(widgetId.current);
		setPending(false);
		setError("send");
	}

	async function signInAsDemo(headers: Record<string, string>) {
		const { error: failed } = await authClient.$fetch("/sign-in/demo", {
			method: "POST",
			headers,
		});
		if (failed) return false;
		router.push(safeNext(lang, next));
		// The shared layout (header, account menu) was rendered signed out.
		router.refresh();
		return true;
	}

	async function sendMagicLink(email: string, headers: Record<string, string>) {
		const { error: failed } = await authClient.signIn.magicLink(
			{
				email,
				callbackURL: safeNext(lang, next),
				errorCallbackURL: `/${lang}/login?error=link`,
				metadata: { lang },
			},
			{ headers },
		);
		if (failed) return false;
		router.push(`/${lang}/login/check`);
		return true;
	}

	const errorText = {
		email: labels.errorEmail,
		link: labels.errorLink,
		send: labels.errorSend,
	};
	return (
		<div className="mx-auto w-full max-w-sm rounded-control bg-surface p-6">
			<h1 className="mb-2 text-2xl font-extrabold">
				{register ? labels.registerTitle : labels.loginTitle}
			</h1>
			<p className="mb-6 text-sm text-muted">
				{register ? labels.registerLead : labels.loginLead}
			</p>
			{error && (
				<p
					role="alert"
					className="mb-4 rounded-control bg-danger/15 p-3 text-sm text-danger"
				>
					{errorText[error]}
				</p>
			)}
			<Script
				src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
				strategy="afterInteractive"
				onReady={() => setScriptReady(true)}
			/>
			<form onSubmit={signIn} className="flex flex-col gap-3">
				<label htmlFor="auth-email" className="text-sm font-bold">
					{labels.email}
				</label>
				<input
					id="auth-email"
					name="email"
					type="email"
					required
					autoComplete="email"
					maxLength={254}
					className="h-10 rounded-control border border-white/20 bg-bg-1 px-3"
				/>
				<div ref={widgetBox} />
				<button
					type="submit"
					disabled={pending}
					className={buttonClasses("primary", "md", "w-full")}
				>
					{labels.send}
				</button>
			</form>
			<p className="my-4 text-center text-xs uppercase text-muted">
				{labels.or}
			</p>
			<div className="flex flex-col gap-2">
				{PROVIDERS.map((p) => (
					<button
						key={p}
						type="button"
						disabled
						className={buttonClasses("outline", "md", "w-full gap-2")}
					>
						{labels.continueWith.replace("{provider}", p)}
						<span className="text-xs font-normal text-muted">
							({labels.comingSoon})
						</span>
					</button>
				))}
			</div>
			<Link
				href={`/${lang}/${register ? "login" : "register"}`}
				className="mt-6 block text-center text-sm underline"
			>
				{register ? labels.toLogin : labels.toRegister}
			</Link>
		</div>
	);
}

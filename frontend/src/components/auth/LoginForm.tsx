"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { type FormEvent, useRef, useState } from "react";
import { Turnstile, type TurnstileHandle } from "@/components/auth/Turnstile";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import { authClient } from "@/lib/auth/auth-client";
import type { OAuthProvider } from "@/lib/auth/auth-env";
import { DEMO_EMAIL, isDemoEmail } from "@/lib/auth/demo-account";
import { safeNext } from "@/lib/auth/next-path";

type Props = {
	labels: Dictionary["auth"];
	lang: string;
	mode: "login" | "register";
	next?: string;
	error?: "email" | "link" | "oauth";
	turnstileSiteKey: string;
	providers?: OAuthProvider[];
};

type FormError = "email" | "link" | "oauth" | "send";

const PROVIDER_NAMES: Record<OAuthProvider, string> = {
	github: "GitHub",
	google: "Google",
};

export function LoginForm({
	labels,
	lang,
	mode,
	next,
	error: initialError,
	turnstileSiteKey,
	providers = [],
}: Props) {
	const register = mode === "register";
	const router = useRouter();
	const [error, setError] = useState<FormError | undefined>(initialError);
	const [pending, setPending] = useState(false);
	const widget = useRef<TurnstileHandle>(null);
	const form = useRef<HTMLFormElement>(null);

	function captchaHeaders(data: FormData) {
		return {
			"x-captcha-response": String(data.get("cf-turnstile-response") ?? ""),
		};
	}

	function failed() {
		widget.current?.reset();
		setPending(false);
		setError("send");
	}

	async function signIn(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setPending(true);
		const data = new FormData(event.currentTarget);
		const email = String(data.get("email") ?? "").trim();
		const headers = captchaHeaders(data);
		const done = isDemoEmail(email)
			? await signInAsDemo(headers)
			: await sendMagicLink(email, headers);
		if (!done) failed();
	}

	// The provider page takes over; Better Auth's client follows its URL.
	async function signInWith(provider: OAuthProvider) {
		if (!form.current) return;
		setPending(true);
		const { error: refused } = await authClient.signIn.social(
			{
				provider,
				callbackURL: safeNext(lang, next),
				errorCallbackURL: `/${lang}/login?error=oauth`,
			},
			{ headers: captchaHeaders(new FormData(form.current)) },
		);
		if (refused) failed();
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
		oauth: labels.errorOAuth,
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
			<form ref={form} onSubmit={signIn} className="flex flex-col gap-3">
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
				<MockAccountNote template={labels.mockNote} />
				<Turnstile siteKey={turnstileSiteKey} ref={widget} />
				<button
					type="submit"
					disabled={pending}
					className={buttonClasses("primary", "md", "w-full")}
				>
					{labels.send}
				</button>
			</form>
			{providers.length > 0 && (
				<>
					<p className="my-4 text-center text-xs uppercase text-muted">
						{labels.or}
					</p>
					<div className="flex flex-col gap-2">
						{providers.map((p) => (
							<button
								key={p}
								type="button"
								disabled={pending}
								onClick={() => signInWith(p)}
								className={buttonClasses("outline", "md", "w-full gap-2")}
							>
								{labels.continueWith.replace("{provider}", PROVIDER_NAMES[p])}
							</button>
						))}
					</div>
				</>
			)}
			<Link
				href={`/${lang}/${register ? "login" : "register"}`}
				className="mt-6 block text-center text-sm underline"
			>
				{register ? labels.toLogin : labels.toRegister}
			</Link>
		</div>
	);
}

// "Try {email}: …" with the demo address set as code.
function MockAccountNote({ template }: { template: string }) {
	const [before, after = ""] = template.split("{email}");
	return (
		<p className="text-xs text-muted">
			{before}
			<code className="font-mono text-foreground">{DEMO_EMAIL}</code>
			{after}
		</p>
	);
}

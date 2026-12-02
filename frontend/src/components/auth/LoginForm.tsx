import Link from "next/link";
import { buttonClasses } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";

type Props = {
	labels: Dictionary["auth"];
	lang: string;
	mode: "login" | "register";
	next?: string;
	error?: "email" | "link";
};

// TODO(auth): wire OAuth providers through Better Auth social sign-in.
const PROVIDERS = ["Google", "Discord", "Steam", "Apple"];

// Plain form post: works without JavaScript.
export function LoginForm({ labels, lang, mode, next, error }: Props) {
	const register = mode === "register";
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
					{error === "email" ? labels.errorEmail : labels.errorLink}
				</p>
			)}
			<form
				action="/api/auth/magic-link"
				method="post"
				className="flex flex-col gap-3"
			>
				<input type="hidden" name="lang" value={lang} />
				{next && <input type="hidden" name="next" value={next} />}
				{/* TODO(auth): Turnstile widget here. */}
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
				<button
					type="submit"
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

import { Resend } from "resend";
import type { AuthEnv } from "./auth-env";

export type MagicLinkEmail = {
	to: string;
	url: string;
	lang: string;
	newUser: boolean;
};

type Sender = Pick<Resend, "emails">;

const TEXT = {
	en: {
		subject: "Your Codevault sign-in link",
		signIn: "Follow this link to sign in to Codevault:",
		signUp:
			"Follow this link to create your Codevault account. By following it you create an account and accept the terms of service:",
		expiry:
			"The link works once and expires in 5 minutes. If you did not ask for it, ignore this email.",
	},
	lt: {
		subject: "Jūsų Codevault prisijungimo nuoroda",
		signIn: "Paspauskite nuorodą, kad prisijungtumėte prie Codevault:",
		signUp:
			"Paspauskite nuorodą, kad sukurtumėte Codevault paskyrą. Paspausdami sukuriate paskyrą ir sutinkate su paslaugų teikimo sąlygomis:",
		expiry:
			"Nuoroda veikia vieną kartą ir galioja 5 minutes. Jei jos neprašėte, ignoruokite šį laišką.",
	},
};

export function magicLinkText({ url, lang, newUser }: MagicLinkEmail) {
	const t = lang === "lt" ? TEXT.lt : TEXT.en;
	return {
		subject: t.subject,
		text: `${newUser ? t.signUp : t.signIn}\n\n${url}\n\n${t.expiry}`,
	};
}

export async function sendMagicLinkEmail(
	mail: MagicLinkEmail,
	env: AuthEnv,
	sender: (key: string) => Sender = (key) => new Resend(key),
) {
	if (!env.resendApiKey) {
		if (env.production) throw new Error("RESEND_API_KEY must be set");
		console.info(`[auth] magic link for ${mail.to}: ${mail.url}`);
		return;
	}
	const { error } = await sender(env.resendApiKey).emails.send({
		from: env.emailFrom,
		to: mail.to,
		...magicLinkText(mail),
	});
	if (error) throw new Error(`resend: ${error.message}`);
}

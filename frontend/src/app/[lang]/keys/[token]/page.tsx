import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { KeyCard } from "@/components/keys/KeyCard";
import { getDictionary, hasLocale } from "@/i18n/dictionaries";
import { orderByToken } from "@/lib/orders/backend";

// The token is a bearer secret: keep the page out of indexes and referrers.
export const metadata: Metadata = {
	robots: { index: false, follow: false },
	referrer: "no-referrer",
};

export default async function GuestKeysPage({
	params,
}: PageProps<"/[lang]/keys/[token]">) {
	const { lang, token } = await params;
	if (!hasLocale(lang)) notFound();
	await connection();
	const order = await orderByToken(token);
	if (order?.status !== "fulfilled") notFound();
	const k = (await getDictionary(lang)).keys;

	return (
		<main className="flex flex-1 flex-col items-center gap-6 bg-bg-1 page-x py-16">
			<h1 className="text-2xl font-bold">{k.page}</h1>
			<p className="font-mono text-xs text-muted">
				{k.order.replace("{id}", order.id)}
			</p>
			{order.keys.map((key) => (
				<KeyCard
					key={key.id}
					keyView={key}
					owner={{ token }}
					lang={lang}
					labels={k}
				/>
			))}
		</main>
	);
}

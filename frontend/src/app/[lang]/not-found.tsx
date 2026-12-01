import Link from "next/link";
import { buttonClasses } from "@/components/ui/Button";
import { getDictionary } from "@/i18n/dictionaries";

// not-found receives no params; `en` is the only locale.
export default async function NotFound() {
	const dict = await getDictionary("en");
	return (
		<main className="flex w-full flex-1 flex-col items-center justify-center gap-4 page-x py-24 text-center">
			<h1 className="text-2xl font-extrabold md:text-4xl">
				{dict.notFound.title}
			</h1>
			<p className="text-muted">{dict.notFound.body}</p>
			<Link href="/en" className={buttonClasses("primary")}>
				{dict.notFound.cta}
			</Link>
		</main>
	);
}

import Link from "next/link";
import { StatusView } from "@/components/layout/StatusView";
import { buttonClasses } from "@/components/ui/Button";
import { getDictionary } from "@/i18n/dictionaries";

// Not-found UI inside the [lang] layout (client navigations). `en` is the
// only locale; not-found receives no params.
export default async function NotFound() {
	const dict = await getDictionary("en");
	return (
		<StatusView title={dict.notFound.title} body={dict.notFound.body}>
			<Link href="/en" className={buttonClasses("primary")}>
				{dict.notFound.cta}
			</Link>
		</StatusView>
	);
}

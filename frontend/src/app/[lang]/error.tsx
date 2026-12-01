"use client";

import Link from "next/link";
import { StatusView } from "@/components/layout/StatusView";
import { buttonClasses } from "@/components/ui/Button";
import en from "@/i18n/dictionaries/en.json";

// Error boundary for pages under [lang], e.g. the backend is down. Client
// component, so it reads the `en` dictionary directly (only locale).
export default function ErrorPage({ retry }: { retry: () => void }) {
	const t = en.error;
	return (
		<StatusView title={t.title} body={t.body}>
			<button
				type="button"
				onClick={retry}
				className={buttonClasses("primary")}
			>
				{t.retry}
			</button>
			<Link href="/en" className={buttonClasses("outline")}>
				{t.home}
			</Link>
		</StatusView>
	);
}

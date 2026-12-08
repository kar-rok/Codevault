"use client";

import { usePathname } from "next/navigation";
import { useEffect, useRef, useState } from "react";

// Past this the skeleton gives way to the old page, so a navigation that
// lands back on the same path (a server redirect) cannot leave it stuck.
const GIVE_UP_MS = 8_000;

type Pending = { from: string; to: string };

function linkTarget(event: MouseEvent): URL | null {
	if (!event.defaultPrevented || event.button !== 0) return null;
	if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
		return null;
	const link = (event.target as Element | null)?.closest?.("a[href]");
	if (!(link instanceof HTMLAnchorElement)) return null;
	if (link.target && link.target !== "_self") return null;
	const url = new URL(link.href, location.href);
	return url.origin === location.origin ? url : null;
}

// The path a client navigation (a Next <Link> click, which prevents the
// default) is heading to, until it lands. Routes without a loading.tsx
// would otherwise show nothing until the server answers; they keep their
// HTTP status codes because no Suspense boundary starts the response early.
export function usePendingPath(
	skip: (from: string, to: string) => boolean = () => false,
): string | null {
	const pathname = usePathname();
	const [pending, setPending] = useState<Pending | null>(null);
	const skipRef = useRef(skip);
	skipRef.current = skip;

	useEffect(() => {
		const onClick = (event: MouseEvent) => {
			const url = linkTarget(event);
			const from = location.pathname;
			if (!url || url.pathname === from || skipRef.current(from, url.pathname))
				return;
			setPending({ from, to: url.pathname });
		};
		const clear = () => setPending(null);
		document.addEventListener("click", onClick);
		window.addEventListener("popstate", clear);
		return () => {
			document.removeEventListener("click", onClick);
			window.removeEventListener("popstate", clear);
		};
	}, []);

	useEffect(() => {
		if (!pending) return;
		const timer = setTimeout(() => setPending(null), GIVE_UP_MS);
		return () => clearTimeout(timer);
	}, [pending]);

	return pending && pending.from === pathname ? pending.to : null;
}

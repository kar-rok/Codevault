import { useEffect, useState } from "react";
import type { ProductView } from "@/lib/catalog/types";
import { MAX_QUERY, MIN_QUERY } from "@/lib/search/limits";

/** Wait after the last keystroke before asking the server. */
const DEBOUNCE_MS = 300;

export type SearchResults = {
	status: "idle" | "loading" | "done" | "error";
	results: ProductView[];
};

const idle: SearchResults = { status: "idle", results: [] };

// Live results for the header. One request per pause in typing; a newer query
// aborts the older request, and an older answer never replaces a newer one.
export function useSearchResults(query: string, lang: string): SearchResults {
	const text = query.trim().slice(0, MAX_QUERY);
	const active = text.length >= MIN_QUERY;
	const key = `${lang}:${text}`;
	const [state, setState] = useState<SearchResults & { key: string }>({
		key: "",
		...idle,
	});

	useEffect(() => {
		if (!active) return;
		const controller = new AbortController();
		const timer = setTimeout(async () => {
			setState({ key, status: "loading", results: [] });
			try {
				const res = await fetch(
					`/api/search?text=${encodeURIComponent(text)}&lang=${encodeURIComponent(lang)}`,
					{ signal: controller.signal },
				);
				if (!res.ok) throw new Error(`search: ${res.status}`);
				const body: { results: ProductView[] } = await res.json();
				if (!controller.signal.aborted) {
					setState({ key, status: "done", results: body.results });
				}
			} catch {
				if (!controller.signal.aborted) {
					setState({ key, status: "error", results: [] });
				}
			}
		}, DEBOUNCE_MS);
		return () => {
			clearTimeout(timer);
			controller.abort();
		};
	}, [active, key, text, lang]);

	if (!active) return idle;
	if (state.key !== key) return { status: "loading", results: [] };
	return { status: state.status, results: state.results };
}

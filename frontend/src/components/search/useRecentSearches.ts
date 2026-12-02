import { useCallback, useEffect, useState } from "react";

export const RECENT_KEY = "codevault:recent-searches";
const MAX_RECENT = 5;

function load(): string[] {
	try {
		const parsed: unknown = JSON.parse(
			localStorage.getItem(RECENT_KEY) ?? "[]",
		);
		if (!Array.isArray(parsed)) return [];
		return parsed
			.filter((x): x is string => typeof x === "string")
			.slice(0, MAX_RECENT);
	} catch {
		return [];
	}
}

function save(list: string[]) {
	try {
		localStorage.setItem(RECENT_KEY, JSON.stringify(list));
	} catch {
		// Private mode or full storage: keep the list in memory only.
	}
}

// Per-browser recent searches. Read after mount so the server render (which
// has no storage) matches the first client render.
export function useRecentSearches() {
	const [recent, setRecent] = useState<string[]>([]);

	useEffect(() => setRecent(load()), []);

	const add = useCallback((query: string) => {
		const text = query.trim();
		if (!text) return;
		setRecent((list) => {
			const lower = text.toLowerCase();
			const next = [
				text,
				...list.filter((x) => x.toLowerCase() !== lower),
			].slice(0, MAX_RECENT);
			save(next);
			return next;
		});
	}, []);

	const remove = useCallback((query: string) => {
		setRecent((list) => {
			const next = list.filter((x) => x !== query);
			save(next);
			return next;
		});
	}, []);

	return { recent, add, remove };
}

"use client";

import {
	ArrowLeft,
	History,
	Search as SearchIcon,
	TrendingUp,
	X,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
	createContext,
	type ReactNode,
	type RefObject,
	use,
	useEffect,
	useId,
	useRef,
	useState,
} from "react";
import { useHeaderMode } from "@/components/layout/HeaderMode";
import { CoverImage } from "@/components/ui/CoverImage";
import type { Platform } from "@/lib/catalog/types";
import { productHref, searchHref } from "@/lib/routes";
import { MIN_QUERY } from "@/lib/search/limits";
import { useRecentSearches } from "./useRecentSearches";
import { type SearchResults, useSearchResults } from "./useSearchResults";

type SearchLabels = {
	open: string;
	back: string;
	clear: string;
	inlinePlaceholder: string;
	overlayPlaceholder: string;
	recent: string;
	removeRecent: string;
	trending: string;
	loading: string;
	noResults: string;
	error: string;
	seeAll: string;
	trendingItems: string[];
};

type SearchState = {
	labels: SearchLabels;
	platforms: Record<Platform, string>;
	lang: string;
	open: boolean;
	query: string;
	recent: string[];
	setQuery: (q: string) => void;
	removeRecent: (item: string) => void;
	/** Saves text (default: the typed query) to recent searches, then closes. */
	pick: (text?: string) => void;
	/** Saves the typed query, then closes with an empty field (a product was opened). */
	openProduct: () => void;
	openSearch: (from?: HTMLElement | null) => void;
	close: () => void;
	/** One request shared by the inline dropdown and the overlay. */
	live: SearchResults;
	/** Opens the results page for the typed text. */
	submit: () => void;
	compact: boolean | null;
	inlineInput: RefObject<HTMLInputElement | null>;
	overlayInput: RefObject<HTMLInputElement | null>;
};

const SearchContext = createContext<SearchState | null>(null);

function useSearch() {
	const ctx = use(SearchContext);
	if (!ctx) throw new Error("Search components need a SearchProvider");
	return ctx;
}

// One search state shared by the inline dropdown and the full-screen overlay.
// The inline field shows while its slot still fits about "Search for games,
// top-ups"; narrower, it collapses to an icon. Switching keeps search open.
// Header mode comes from HeaderModeProvider; `compact` overrides it (tests).
export function SearchProvider({
	labels,
	platforms,
	lang,
	children,
	compact: forced,
}: {
	labels: SearchLabels;
	platforms: Record<Platform, string>;
	lang: string;
	children: ReactNode;
	compact?: boolean;
}) {
	const mode = useHeaderMode();
	const compact = forced ?? mode.compact;
	const router = useRouter();
	const pathname = usePathname();
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const live = useSearchResults(query, lang);
	const recent = useRecentSearches();
	const opener = useRef<HTMLElement | null>(null);
	const inlineInput = useRef<HTMLInputElement>(null);
	const overlayInput = useRef<HTMLInputElement>(null);

	// Keep focus in whichever input is visible when the form switches.
	useEffect(() => {
		if (open) (compact ? overlayInput : inlineInput).current?.focus();
	}, [open, compact]);

	useEffect(() => {
		if (!open) return;
		const onKey = (e: KeyboardEvent) => {
			if (e.key === "Escape") close();
		};
		document.addEventListener("keydown", onKey);
		document.body.style.overflow = "hidden";
		return () => {
			document.removeEventListener("keydown", onKey);
			document.body.style.overflow = "";
		};
	});

	// After a search the field keeps what was searched; dismissing clears it.
	function close(keep = "") {
		setOpen(false);
		setQuery(keep);
		inlineInput.current?.blur();
		opener.current?.focus();
		opener.current = null;
	}

	// The searched text stays only on the results page; opening a product
	// (e.g. a card there) clears it.
	useEffect(() => {
		if (pathname !== searchHref(lang, "").split("?")[0]) setQuery("");
	}, [pathname, lang]);

	function submit() {
		const text = query.trim();
		if (!text) return;
		recent.add(text);
		router.push(searchHref(lang, text));
		close(text);
	}

	const value: SearchState = {
		labels,
		platforms,
		lang,
		open,
		query,
		recent: recent.recent,
		setQuery: (q) => {
			setQuery(q);
			setOpen(true);
		},
		removeRecent: recent.remove,
		openProduct: () => {
			recent.add(query);
			close();
		},
		pick: (text) => {
			const picked = (text ?? query).trim();
			recent.add(picked);
			close(picked);
		},
		openSearch: (from) => {
			opener.current = from ?? null;
			setOpen(true);
		},
		close,
		submit,
		live,
		compact,
		inlineInput,
		overlayInput,
	};

	return <SearchContext value={value}>{children}</SearchContext>;
}

const row =
	"flex w-full items-center gap-3 border-b border-surface py-2.5 text-left text-sm";

// Below MIN_QUERY the panel suggests searches; from there it shows results.
function Panel() {
	const { query } = useSearch();
	return query.trim().length >= MIN_QUERY ? <Results /> : <Suggestions />;
}

function Results() {
	const { labels, platforms, lang, query, pick, openProduct, live } =
		useSearch();
	const { status, results } = live;
	const message =
		status === "error"
			? labels.error
			: status === "done" && results.length === 0
				? labels.noResults
				: status !== "done"
					? labels.loading
					: null;
	return (
		<div className="flex flex-col px-4 py-4">
			{/* Always mounted so screen readers announce changes. */}
			<p
				role="status"
				className={message ? "py-2.5 text-sm text-muted-2" : "sr-only"}
			>
				{message}
			</p>
			{!message && (
				<ul>
					{results.map((p) => (
						<li key={p.slug}>
							<Link
								href={productHref(lang, p.slug)}
								onClick={openProduct}
								className={`${row} hover:text-primary`}
							>
								<CoverImage
									imageKey={p.imageKey}
									name={p.name}
									decorative
									className="h-10 w-7.5 rounded-sm"
								/>
								<span className="flex min-w-0 flex-1 flex-col">
									<span className="truncate font-bold">{p.name}</span>
									<span className="text-xs text-muted-2">
										{platforms[p.platform]} · {p.regionLabel}
									</span>
								</span>
								<span className="font-bold">{p.final}</span>
							</Link>
						</li>
					))}
				</ul>
			)}
			<Link
				href={searchHref(lang, query.trim())}
				onClick={() => pick()}
				className="pt-3 text-sm font-bold text-primary underline"
			>
				{labels.seeAll}
			</Link>
		</div>
	);
}

function Suggestions() {
	const { labels, lang, recent, removeRecent, pick } = useSearch();
	return (
		<div className="flex flex-col gap-5 px-4 py-4">
			{recent.length > 0 && (
				<section>
					<h2 className="mb-1 text-xs text-muted-2">{labels.recent}</h2>
					<ul>
						{recent.map((item) => (
							<li key={item} className={row}>
								<History aria-hidden size={16} className="shrink-0" />
								<Link
									href={searchHref(lang, item)}
									onClick={() => pick(item)}
									className="flex-1 hover:text-primary"
								>
									{item}
								</Link>
								<button
									type="button"
									aria-label={`${labels.removeRecent}: ${item}`}
									onClick={() => removeRecent(item)}
									className="text-muted-2 hover:text-foreground"
								>
									<X aria-hidden size={16} />
								</button>
							</li>
						))}
					</ul>
				</section>
			)}
			<section>
				<h2 className="mb-1 text-xs text-muted-2">{labels.trending}</h2>
				<ul>
					{labels.trendingItems.map((item) => (
						<li key={item} className={`${row} font-bold last:border-b-0`}>
							<TrendingUp aria-hidden size={16} className="shrink-0" />
							<Link
								href={searchHref(lang, item)}
								onClick={() => pick(item)}
								className="flex-1 hover:text-primary"
							>
								{item}
							</Link>
						</li>
					))}
				</ul>
			</section>
		</div>
	);
}

// Desktop: field in the header; focusing it drops the suggestions below and
// dims the rest of the page.
export function SearchInline() {
	const { labels, compact } = useSearch();
	const { setCompact, root, locked } = useHeaderMode();
	const slot = useRef<HTMLDivElement>(null);
	const probe = useRef<HTMLSpanElement>(null);
	const switchedAt = useRef(0);

	// In the wide layout the slot (flex-1) is what's left for the field; once it
	// can't fit the probe text ("Search for games, top-ups") the whole header
	// goes mobile. The mobile layout frees space, so switching back waits until
	// the header is wider than where it switched (no flip-flopping).
	useEffect(() => {
		const el = slot.current;
		const header = root.current;
		if (locked || !el || !header || typeof ResizeObserver === "undefined")
			return;
		const measure = () => {
			const width = header.clientWidth;
			if (width === 0) return;
			if (switchedAt.current && width <= switchedAt.current) return;
			if (switchedAt.current) {
				switchedAt.current = 0;
				setCompact(false);
				return;
			}
			// Allow ~20% below the full probe width before going mobile.
			const need = ((probe.current?.offsetWidth ?? 0) + 64) * 0.8;
			if (el.clientWidth < need) {
				switchedAt.current = width;
				setCompact(true);
			} else setCompact(false);
		};
		const observer = new ResizeObserver(measure);
		observer.observe(header);
		measure();
		return () => observer.disconnect();
	}, [setCompact, root, locked]);

	return (
		<div ref={slot} className="relative min-w-0 flex-1">
			<span aria-hidden="true" className="absolute size-0 overflow-hidden">
				<span
					ref={probe}
					className="invisible inline-block text-base font-bold whitespace-nowrap"
				>
					{labels.inlinePlaceholder.split(",").slice(0, 2).join(",")}
				</span>
			</span>
			{compact !== true && (
				<div className="compact:hidden auto-sm:hidden">
					<InlineField />
				</div>
			)}
		</div>
	);
}

function InlineField() {
	const {
		labels,
		open,
		query,
		setQuery,
		openSearch,
		close,
		submit,
		inlineInput,
	} = useSearch();
	const panelId = useId();
	return (
		<div className={`relative ${open ? "z-50" : ""}`}>
			{open && (
				<button
					type="button"
					tabIndex={-1}
					aria-hidden="true"
					data-testid="search-backdrop"
					onClick={() => close()}
					className="fixed inset-0 cursor-default bg-backdrop"
				/>
			)}
			<label
				className={`relative flex h-12 w-full items-center gap-3 px-4 ${
					open
						? "border border-white bg-bg-1"
						: "border border-white bg-transparent"
				}`}
			>
				<SearchIcon aria-hidden size={22} className="shrink-0 text-muted-2" />
				<input
					ref={inlineInput}
					type="search"
					role="combobox"
					aria-expanded={open}
					aria-controls={panelId}
					aria-autocomplete="list"
					aria-label={labels.inlinePlaceholder}
					placeholder={labels.inlinePlaceholder}
					value={query}
					onFocus={() => openSearch()}
					onChange={(e) => setQuery(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter") submit();
					}}
					className="w-full min-w-0 bg-transparent text-base font-bold text-foreground placeholder:text-muted focus:outline-none [&::-webkit-search-cancel-button]:hidden"
				/>
			</label>
			{open && (
				<div
					id={panelId}
					data-testid="search-dropdown"
					className="absolute inset-x-0 top-full max-h-[70vh] overflow-y-auto bg-surface-2 shadow-xl shadow-shadow"
				>
					<Panel />
				</div>
			)}
		</div>
	);
}

// Narrow screens: icon next to the cart opening a full-screen search.
export function SearchOverlay() {
	const {
		labels,
		open,
		query,
		setQuery,
		openSearch,
		close,
		submit,
		compact,
		overlayInput,
	} = useSearch();
	if (compact === false) return null;
	return (
		<div className="auto-md:hidden">
			<button
				type="button"
				aria-label={labels.open}
				onClick={(e) => openSearch(e.currentTarget)}
				className="flex size-10 items-center justify-center text-muted-2 hover:text-foreground"
			>
				<SearchIcon aria-hidden size={22} />
			</button>
			{open && (
				<div
					role="dialog"
					aria-modal="true"
					aria-label={labels.open}
					className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-surface-2"
				>
					<div className="flex items-center gap-3 border-b border-bg-1 px-3 py-2">
						<button
							type="button"
							aria-label={labels.back}
							onClick={() => close()}
							className="flex size-10 shrink-0 items-center justify-center text-muted-2"
						>
							<ArrowLeft aria-hidden size={20} />
						</button>
						<input
							ref={overlayInput}
							type="search"
							aria-label={labels.overlayPlaceholder}
							placeholder={labels.overlayPlaceholder}
							value={query}
							onChange={(e) => setQuery(e.target.value)}
							onKeyDown={(e) => {
								if (e.key === "Enter") submit();
							}}
							className="h-10 min-w-0 flex-1 bg-transparent text-lg font-bold text-foreground placeholder:text-muted focus:outline-none [&::-webkit-search-cancel-button]:hidden"
						/>
						<button
							type="button"
							aria-label={labels.clear}
							onClick={() => (query ? setQuery("") : close())}
							className="flex size-10 shrink-0 items-center justify-center"
						>
							<X aria-hidden size={24} />
						</button>
					</div>
					<Panel />
				</div>
			)}
		</div>
	);
}

"use client";

import { Ban, Search, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { Dictionary } from "@/i18n/dictionaries";
import { countryName, withCountry } from "./country";

type RegionRestrictionsProps = {
	regionLabel: string;
	countries: string[];
	viewerCountry: string;
	lang: string;
	labels: Dictionary["product"]["restrictions"];
};

// "region restrictions" link and its modal: where the product activates,
// where the viewer is, and a searchable list of allowed countries.
export function RegionRestrictions({
	regionLabel,
	countries,
	viewerCountry,
	lang,
	labels,
}: RegionRestrictionsProps) {
	const [open, setOpen] = useState(false);
	const [query, setQuery] = useState("");
	const dialogRef = useRef<HTMLDialogElement>(null);
	const titleId = useId();
	const viewer = countryName(lang, viewerCountry);

	const allowed = useMemo(
		() =>
			countries
				.map((code) => countryName(lang, code))
				.sort((a, b) => a.localeCompare(b, lang)),
		[countries, lang],
	);
	const shown = allowed.filter((name) =>
		name.toLocaleLowerCase(lang).includes(query.trim().toLocaleLowerCase(lang)),
	);

	useEffect(() => {
		if (open) dialogRef.current?.showModal();
	}, [open]);

	const close = () => dialogRef.current?.close();

	return (
		<>
			<button
				type="button"
				onClick={() => setOpen(true)}
				className="font-bold text-primary hover:underline"
			>
				{labels.link}
			</button>
			{open && (
				// biome-ignore lint/a11y/useKeyWithClickEvents: backdrop click is a pointer shortcut; keyboard users close with Esc (native) or the close button.
				<dialog
					ref={dialogRef}
					aria-labelledby={titleId}
					onClose={() => {
						setOpen(false);
						setQuery("");
					}}
					// A click on the backdrop lands on the dialog itself.
					onClick={(e) => e.target === e.currentTarget && close()}
					className="m-auto max-h-[min(25rem,90vh)] w-[min(25rem,calc(100vw-2rem))] overflow-y-auto bg-nav text-foreground backdrop:bg-backdrop"
				>
					<div className="flex gap-3 border-b border-surface-2 p-5">
						<Ban aria-hidden="true" className="size-8 shrink-0 text-danger" />
						<div className="flex flex-1 flex-col gap-1">
							<h2 id={titleId} className="font-bold">
								{withCountry(labels.title, viewer)}
							</h2>
							<p className="text-xs text-muted">{labels.why}</p>
						</div>
						<button
							type="button"
							onClick={close}
							aria-label={labels.close}
							className="self-start"
						>
							<X aria-hidden="true" className="size-5" />
						</button>
					</div>
					<dl className="grid grid-cols-2 gap-4 border-b border-surface-2 p-5">
						<div>
							<dt className="text-xs text-muted">{labels.restrictedTo}</dt>
							<dd className="font-bold">
								{regionLabel.toLocaleUpperCase(lang)}
							</dd>
						</div>
						<div>
							<dt className="text-xs text-muted">{labels.yourCountry}</dt>
							<dd className="font-bold">{viewer.toLocaleUpperCase(lang)}</dd>
						</div>
					</dl>
					<div className="flex flex-col gap-4 p-5">
						<label className="flex items-center gap-2 bg-surface px-3 py-2">
							<Search aria-hidden="true" className="size-4 text-muted" />
							<input
								type="search"
								value={query}
								onChange={(e) => setQuery(e.target.value)}
								aria-label={labels.search}
								placeholder={labels.search}
								className="w-full bg-transparent text-sm outline-none"
							/>
						</label>
						<p className="font-bold" id={`${titleId}-allowed`}>
							{labels.allowed}
						</p>
						{shown.length > 0 ? (
							<ul
								aria-labelledby={`${titleId}-allowed`}
								className="flex flex-col gap-1 text-sm"
							>
								{shown.map((name) => (
									<li key={name}>{name}</li>
								))}
							</ul>
						) : (
							<p className="text-sm text-muted">{labels.noMatch}</p>
						)}
					</div>
				</dialog>
			)}
		</>
	);
}

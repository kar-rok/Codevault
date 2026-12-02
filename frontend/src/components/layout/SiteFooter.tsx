import Link from "next/link";
import { Button } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";
import { categoryHref } from "@/lib/routes";

type SiteFooterProps = { dict: Dictionary; lang: string };

export function SiteFooter({ dict, lang }: SiteFooterProps) {
	const f = dict.footer;
	return (
		<footer className="bg-footer text-sm text-muted">
			<div className="grid grid-cols-2 gap-8 page-x py-10 md:grid-cols-5">
				{f.columns.map((col) => (
					<div key={col.title}>
						<h2 className="mb-3 font-bold text-foreground">{col.title}</h2>
						<ul className="flex flex-col gap-2">
							{col.links.map((link) => (
								<li key={link.slug}>
									<Link
										href={categoryHref(lang, link.slug)}
										className="hover:text-foreground"
									>
										{link.label}
									</Link>
								</li>
							))}
						</ul>
					</div>
				))}
				{/* Inert until a mailing backend exists: the button doesn't submit. */}
				<form className="col-span-2 flex flex-col gap-3 md:col-span-1">
					<h2 className="font-bold text-foreground">{f.deals}</h2>
					<input
						type="email"
						aria-label={f.emailPlaceholder}
						placeholder={f.emailPlaceholder}
						className="h-10 rounded-control bg-surface-2 px-3 text-foreground placeholder:text-muted focus:outline-none"
					/>
					<Button>{f.subscribe}</Button>
				</form>
			</div>
			<div className="border-t border-surface">
				<div className="flex flex-col gap-2 page-x py-4 text-xs md:flex-row md:justify-between">
					<span>{dict.header.locale}</span>
					<span>{f.copyright}</span>
				</div>
			</div>
		</footer>
	);
}

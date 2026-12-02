import Link from "next/link";
import type { BrandView } from "@/lib/catalog/types";
import { categoryHref } from "@/lib/routes";

// Image-only eGift brand tile linking to its category. Brand art comes with R2.
export function BrandTile({ brand, lang }: { brand: BrandView; lang: string }) {
	return (
		<Link
			href={categoryHref(lang, brand.slug)}
			aria-label={brand.title}
			className="block aspect-[4/3] w-full rounded bg-card transition-colors hover:bg-surface-2"
		/>
	);
}

import Image from "next/image";
import Link from "next/link";
import { assetURL } from "@/lib/assets/url";
import type { BrandView } from "@/lib/catalog/types";
import { categoryHref } from "@/lib/routes";

const LOGO_WIDTH = 320;
const LOGO_HEIGHT = 240;

// eGift brand tile linking to its category: the logo when one is stored,
// otherwise the brand name as text.
export function BrandTile({ brand, lang }: { brand: BrandView; lang: string }) {
	const logo = assetURL(brand.imageKey);
	return (
		<Link
			href={categoryHref(lang, brand.slug)}
			className="flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded bg-card p-3 text-center font-extrabold transition-colors hover:bg-surface-2"
		>
			{logo ? (
				<Image
					src={logo}
					alt={brand.title}
					width={LOGO_WIDTH}
					height={LOGO_HEIGHT}
					unoptimized
					className="size-full object-contain"
				/>
			) : (
				brand.title
			)}
		</Link>
	);
}

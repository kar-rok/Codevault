import {
	Apple,
	CreditCard,
	Gamepad2,
	Gift,
	type LucideIcon,
	Monitor,
	Smartphone,
	Sparkles,
	Tag,
	Wallet,
} from "lucide-react";
import Link from "next/link";
import { Carousel } from "@/components/carousel/Carousel";
import { categoryHref } from "@/lib/routes";

const icons: LucideIcon[] = [
	Gamepad2,
	CreditCard,
	Gift,
	Wallet,
	Monitor,
	Tag,
	Sparkles,
	Smartphone,
	Apple,
];

type CategoryStripProps = {
	items: { label: string; slug: string }[];
	lang: string;
	labels: { prev: string; next: string };
};

export function CategoryStrip({ items, lang, labels }: CategoryStripProps) {
	return (
		<Carousel variant="strip" labels={labels} itemClassName="w-[6.5rem]">
			{items.map((item, i) => {
				const Icon = icons[i % icons.length];
				return (
					<Link
						key={item.slug}
						href={categoryHref(lang, item.slug)}
						className="flex flex-col items-center gap-2 py-1 text-center text-xs text-muted-2 hover:text-foreground"
					>
						<span className="flex size-12 items-center justify-center">
							<Icon aria-hidden size={30} strokeWidth={1.5} />
						</span>
						{item.label}
					</Link>
				);
			})}
		</Carousel>
	);
}

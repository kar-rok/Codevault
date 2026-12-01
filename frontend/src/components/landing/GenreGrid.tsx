import {
	Crosshair,
	Dices,
	Flag,
	Ghost,
	type LucideIcon,
	Map as MapIcon,
	Puzzle,
	Rocket,
	Shield,
	Swords,
	Trophy,
	Wand2,
	Zap,
} from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/Button";
import { categoryHref } from "@/lib/routes";

const icons: LucideIcon[] = [
	Zap,
	MapIcon,
	Rocket,
	Dices,
	Wand2,
	Shield,
	Puzzle,
	Flag,
	Trophy,
	Crosshair,
	Swords,
	Ghost,
];

type GenreGridProps = {
	genres: { label: string; slug: string; count: string }[];
	lang: string;
	loadMore: string;
};

export function GenreGrid({ genres, lang, loadMore }: GenreGridProps) {
	return (
		<>
			<ul className="grid grid-cols-3 gap-2 sm:grid-cols-4 md:grid-cols-6 desk:grid-cols-8">
				{genres.map((genre, i) => {
					const Icon = icons[i % icons.length];
					return (
						<li key={genre.slug}>
							<Link
								href={categoryHref(lang, genre.slug)}
								className="flex flex-col items-center gap-1 rounded bg-bg-2 px-1.5 py-2.5 text-center shadow-md shadow-shadow transition-colors hover:bg-white/5"
							>
								<span className="text-[10px] text-muted-2">{genre.count}</span>
								<span className="flex size-7 items-center justify-center rounded-full border border-muted-2">
									<Icon aria-hidden size={14} />
								</span>
								<span className="text-xs font-bold">{genre.label}</span>
							</Link>
						</li>
					);
				})}
			</ul>
			<div className="mt-6 flex justify-center">
				<Button variant="outline">{loadMore}</Button>
			</div>
		</>
	);
}

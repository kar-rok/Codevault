"use client";

import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";

export type CarouselVariant = "row" | "strip";

type CarouselControlsProps = {
	variant: CarouselVariant;
	labels: { prev: string; next: string };
};

const variantClasses: Record<CarouselVariant, string> = {
	// Square, translucent, flush on the card edges, shown on row hover only.
	row: "size-10 rounded-sm bg-arrow-bg text-arrow-fg opacity-0 transition-opacity group-hover/carousel:opacity-100 focus-visible:opacity-100",
	// Circular outline arrows in the strip's side gutters.
	strip: "size-8 text-muted-2 hover:text-foreground",
};

const sideClasses: Record<CarouselVariant, [string, string]> = {
	row: ["left-0", "right-0"],
	strip: ["-left-2", "-right-2"],
};

// Progressive enhancement over a native scroll-snap track: pointer users get
// paging arrows, touch users just swipe (arrows hidden via `hover: none`).
export function CarouselControls({ variant, labels }: CarouselControlsProps) {
	const anchor = useRef<HTMLSpanElement>(null);
	const [atStart, setAtStart] = useState(true);
	const [atEnd, setAtEnd] = useState(true);

	const track = () =>
		anchor.current?.parentElement?.querySelector("ul") ?? null;

	useEffect(() => {
		const el = anchor.current?.parentElement?.querySelector("ul");
		if (!el) return;
		const update = () => {
			setAtStart(el.scrollLeft <= 1);
			setAtEnd(el.scrollLeft + el.clientWidth >= el.scrollWidth - 1);
		};
		update();
		el.addEventListener("scroll", update, { passive: true });
		const observer = new ResizeObserver(update);
		observer.observe(el);
		return () => {
			el.removeEventListener("scroll", update);
			observer.disconnect();
		};
	}, []);

	const page = (dir: 1 | -1) => {
		const el = track();
		if (el) el.scrollBy({ left: dir * el.clientWidth, behavior: "smooth" });
	};

	const base = `absolute top-1/2 z-20 hidden -translate-y-1/2 items-center justify-center can-hover:flex ${variantClasses[variant]}`;
	const [left, right] = sideClasses[variant];

	return (
		<span ref={anchor} className="contents">
			{!atStart && (
				<button
					type="button"
					aria-label={labels.prev}
					onClick={() => page(-1)}
					className={`${base} ${left}`}
				>
					<ChevronLeft
						aria-hidden
						size={22}
						className="block shrink-0 -translate-x-px"
					/>
				</button>
			)}
			{!atEnd && (
				<button
					type="button"
					aria-label={labels.next}
					onClick={() => page(1)}
					className={`${base} ${right}`}
				>
					<ChevronRight
						aria-hidden
						size={22}
						className="block shrink-0 translate-x-px"
					/>
				</button>
			)}
		</span>
	);
}

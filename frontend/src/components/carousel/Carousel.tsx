import { Children, type ReactNode } from "react";
import { CarouselControls, type CarouselVariant } from "./CarouselControls";

type CarouselProps = {
	children: ReactNode;
	itemClassName: string;
	variant: CarouselVariant;
	labels: { prev: string; next: string };
	label?: string;
};

export function Carousel({
	children,
	itemClassName,
	variant,
	labels,
	label,
}: CarouselProps) {
	return (
		<div
			className={`group/carousel relative ${variant === "strip" ? "can-hover:px-10" : ""}`}
		>
			<ul
				aria-label={label}
				className="scrollbar-none flex snap-x snap-mandatory gap-5 overflow-x-auto overscroll-x-contain"
			>
				{Children.map(children, (child) => (
					<li className={`shrink-0 snap-start ${itemClassName}`}>{child}</li>
				))}
			</ul>
			<CarouselControls variant={variant} labels={labels} />
		</div>
	);
}

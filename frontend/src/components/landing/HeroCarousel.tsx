// Full-bleed placeholder hero like the reference store's: one wide banner plus three tall
// promo tiles. Real slides and auto-advance come later.
export function HeroCarousel() {
	return (
		<section
			aria-hidden="true"
			className="mx-auto flex h-[clamp(10rem,30vw,22.625rem)] w-full max-w-[113rem]"
		>
			<div className="flex-1 bg-gradient-to-r from-surface-2 to-nav" />
			{[0, 1, 2].map((i) => (
				<div
					key={i}
					className="w-[14%] border-l border-bg-1 bg-card md:w-[10%]"
				/>
			))}
		</section>
	);
}

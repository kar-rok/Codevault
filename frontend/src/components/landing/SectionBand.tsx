import type { ReactNode } from "react";

type SectionBandProps = {
	tone: 1 | 2;
	title?: string;
	children: ReactNode;
};

export function SectionBand({ tone, title, children }: SectionBandProps) {
	return (
		<section className={tone === 1 ? "bg-bg-1" : "bg-bg-2"}>
			<div className="w-full page-x py-8 phone:py-10">
				{title && (
					<h2 className="mb-6 text-2xl font-extrabold md:text-[2rem]">
						{title}
					</h2>
				)}
				{children}
			</div>
		</section>
	);
}

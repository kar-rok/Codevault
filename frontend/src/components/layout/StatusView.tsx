import type { ReactNode } from "react";

// Full-width message for 404 and error pages.
export function StatusView({
	title,
	body,
	children,
}: {
	title: string;
	body: string;
	children: ReactNode;
}) {
	return (
		<main className="flex w-full flex-1 flex-col items-center justify-center gap-4 page-x py-24 text-center">
			<h1 className="text-2xl font-extrabold md:text-4xl">{title}</h1>
			<p className="text-muted">{body}</p>
			<div className="flex flex-wrap justify-center gap-3">{children}</div>
		</main>
	);
}

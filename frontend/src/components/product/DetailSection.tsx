import { type ReactNode, useId } from "react";

// A titled block of the product page body.
export function DetailSection({
	title,
	children,
}: {
	title: string;
	children: ReactNode;
}) {
	const headingId = useId();
	return (
		<section
			aria-labelledby={headingId}
			className="flex flex-col gap-3 rounded bg-bg-2 p-5"
		>
			<h2 id={headingId} className="text-xl font-extrabold">
				{title}
			</h2>
			{children}
		</section>
	);
}

// Label/value rows; rows without a value are left out.
export function DetailList({
	rows,
}: {
	rows: { label: string; value: string | null }[];
}) {
	return (
		<dl className="grid grid-cols-[max-content_1fr] gap-x-6 gap-y-2 text-sm">
			{rows
				.filter((row) => row.value)
				.map((row) => (
					<div key={row.label} className="contents">
						<dt className="text-muted">{row.label}</dt>
						<dd>{row.value}</dd>
					</div>
				))}
		</dl>
	);
}

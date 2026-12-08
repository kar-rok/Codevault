import type { ReactNode } from "react";

// Loading placeholders shaped like the page that is on its way (loading.tsx).
// They pulse only when the visitor allows motion.

export function Skeleton({ className = "" }: { className?: string }) {
	return (
		<span
			className={`block animate-pulse rounded bg-surface-2/60 motion-reduce:animate-none ${className}`}
		/>
	);
}

type SkeletonPageProps = {
	/** "div" inside a layout that already renders <main> (account). */
	as?: "main" | "div";
	className?: string;
	children: ReactNode;
};

export function SkeletonPage({
	as: Tag = "main",
	className = "",
	children,
}: SkeletonPageProps) {
	return (
		<Tag aria-busy="true" data-skeleton-page className={`flex-1 ${className}`}>
			<div aria-hidden="true" className="contents">
				{children}
			</div>
		</Tag>
	);
}

export function SkeletonTitle({ className = "" }: { className?: string }) {
	return <Skeleton className={`mb-6 h-8 w-64 max-w-full ${className}`} />;
}

export function SkeletonCards({ count = 10 }: { count?: number }) {
	return (
		<div className="grid grid-cols-2 gap-5 md:grid-cols-3 lg:grid-cols-4 desk:grid-cols-5">
			{Array.from({ length: count }, (_, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
				<Skeleton key={i} className="h-80" />
			))}
		</div>
	);
}

export function SkeletonLines({ count = 3 }: { count?: number }) {
	return (
		<div className="flex flex-col gap-3">
			{Array.from({ length: count }, (_, i) => (
				// biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
				<Skeleton key={i} className="h-16" />
			))}
		</div>
	);
}

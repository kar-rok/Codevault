import {
	Skeleton,
	SkeletonCards,
	SkeletonLines,
	SkeletonPage,
	SkeletonTitle,
} from "@/components/ui/Skeleton";

// Page-shaped placeholders, shown on client navigation: by loading.tsx where
// a route has one, else by the navigation skeleton (RouteSkeleton).

export function LandingSkeleton() {
	return (
		<SkeletonPage>
			<Skeleton className="mx-auto h-[clamp(14rem,30vw,22.625rem)] w-full max-w-[113rem] rounded-none" />
			<div className="bg-bg-1 page-x py-8 phone:py-10">
				<Skeleton className="h-12" />
			</div>
			<div className="bg-bg-2 page-x py-8 phone:py-10">
				<SkeletonTitle />
				<SkeletonCards count={5} />
			</div>
		</SkeletonPage>
	);
}

export function ProductSkeleton() {
	return (
		<SkeletonPage className="bg-bg-1 page-x py-8">
			<div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_minmax(18rem,27%)]">
				<div className="flex flex-col gap-6">
					<div className="flex gap-6">
						<Skeleton className="h-60 w-44 shrink-0" />
						<div className="flex flex-1 flex-col gap-3">
							<Skeleton className="h-9 w-3/4" />
							<Skeleton className="h-5 w-1/3" />
							<Skeleton className="h-5 w-1/2" />
						</div>
					</div>
					<SkeletonLines count={3} />
				</div>
				<Skeleton className="h-72" />
			</div>
		</SkeletonPage>
	);
}

// Category and search results.
export function GridSkeleton() {
	return (
		<SkeletonPage className="bg-bg-1 page-x py-8">
			<SkeletonTitle />
			<SkeletonCards />
		</SkeletonPage>
	);
}

// Inside the account layout, which already renders <main> and the nav.
export function AccountSkeleton() {
	return (
		<SkeletonPage as="div">
			<SkeletonTitle />
			<SkeletonLines count={4} />
		</SkeletonPage>
	);
}

export function OrderDetailsSkeleton() {
	return (
		<SkeletonPage as="div">
			<SkeletonTitle />
			<div className="flex flex-col gap-4">
				<Skeleton className="h-28" />
				<SkeletonLines count={2} />
			</div>
		</SkeletonPage>
	);
}

// The account layout too: the navigation skeleton replaces it while it loads.
export function AccountShellSkeleton() {
	return (
		<SkeletonPage className="flex flex-col bg-bg-2 md:flex-row">
			<Skeleton className="h-12 rounded-none md:h-auto md:w-64" />
			<div className="min-w-0 flex-1 px-4 py-6 md:px-8">
				<SkeletonTitle />
				<SkeletonLines count={4} />
			</div>
		</SkeletonPage>
	);
}

export function CartSkeleton() {
	return (
		<SkeletonPage className="bg-bg-1 page-x py-8">
			<div className="grid items-start gap-6 lg:grid-cols-[1fr_22rem]">
				<div className="panel flex flex-col gap-4">
					<Skeleton className="h-7 w-40" />
					<Skeleton className="h-20" />
					<Skeleton className="h-20" />
				</div>
				<div className="panel flex flex-col gap-3">
					<Skeleton className="h-6 w-32" />
					<Skeleton className="h-24" />
					<Skeleton className="h-10" />
				</div>
			</div>
		</SkeletonPage>
	);
}

export function PaymentSkeleton() {
	return (
		<SkeletonPage className="bg-bg-1 page-x py-8">
			<div className="grid items-start gap-6 lg:grid-cols-[1fr_24rem]">
				<div className="panel flex flex-col gap-2">
					<Skeleton className="mb-3 h-7 w-48" />
					{["a", "b", "c", "d"].map((k) => (
						<Skeleton key={k} className="h-16" />
					))}
				</div>
				<div className="flex flex-col gap-4">
					<div className="panel flex flex-col gap-3">
						<Skeleton className="h-6 w-36" />
						<Skeleton className="h-12" />
					</div>
					<div className="panel flex flex-col gap-3">
						<Skeleton className="h-6 w-32" />
						<Skeleton className="h-24" />
						<Skeleton className="h-10" />
					</div>
				</div>
			</div>
		</SkeletonPage>
	);
}

export function CompleteSkeleton() {
	return (
		<SkeletonPage className="flex flex-col items-center gap-8 bg-bg-1 page-x py-16">
			<Skeleton className="h-4 w-40" />
			<div className="panel flex w-full max-w-2xl flex-col items-center gap-4">
				<Skeleton className="size-12 rounded-full" />
				<Skeleton className="h-6 w-56" />
				<Skeleton className="h-24 w-full" />
			</div>
		</SkeletonPage>
	);
}

// Login, register, keys and anything else.
export function GenericSkeleton() {
	return (
		<SkeletonPage className="bg-bg-1 page-x py-12">
			<SkeletonTitle />
			<SkeletonLines />
		</SkeletonPage>
	);
}

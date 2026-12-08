import type { ComponentType } from "react";
import { isCategorySlug, isProductSlug } from "@/i18n/reserved-slugs";
import {
	AccountShellSkeleton,
	CartSkeleton,
	CompleteSkeleton,
	GenericSkeleton,
	GridSkeleton,
	LandingSkeleton,
	PaymentSkeleton,
	ProductSkeleton,
} from "./PageSkeletons";

// The placeholder for the page a path leads to.
export function skeletonFor(pathname: string, lang: string): ComponentType {
	const [first, second, third] = pathname
		.slice(`/${lang}`.length)
		.split("/")
		.filter(Boolean);
	if (!first) return LandingSkeleton;
	if (first === "all") return GridSkeleton;
	if (first === "store" && second && isCategorySlug(second) && !third)
		return GridSkeleton;
	if (first === "account") return AccountShellSkeleton;
	if (first === "checkout") {
		if (!second) return CartSkeleton;
		if (second === "payment") return PaymentSkeleton;
		if (second === "complete") return CompleteSkeleton;
		return GenericSkeleton;
	}
	if (isProductSlug(first) && !second) return ProductSkeleton;
	return GenericSkeleton;
}

const inAccount = (pathname: string, lang: string) =>
	pathname === `/${lang}/account` || pathname.startsWith(`/${lang}/account/`);

// Between account pages the account layout stays and its loading.tsx
// shows the placeholder, so the navigation skeleton steps aside.
export function hasOwnLoading(from: string, to: string, lang: string) {
	return inAccount(from, lang) && inAccount(to, lang);
}

export function RouteSkeleton({
	pathname,
	lang,
}: {
	pathname: string;
	lang: string;
}) {
	const Placeholder = skeletonFor(pathname, lang);
	return <Placeholder />;
}

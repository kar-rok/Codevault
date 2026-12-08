"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { type CheckoutStep, checkoutStep } from "@/components/checkout/steps";
import {
	hasOwnLoading,
	RouteSkeleton,
} from "@/components/skeletons/RouteSkeleton";
import { usePendingPath } from "./usePendingPath";

type SiteShellProps = {
	lang: string;
	site: ReactNode;
	footer: ReactNode;
	/** One pre-rendered checkout header per step. */
	checkout: Record<CheckoutStep, ReactNode>;
	children: ReactNode;
};

// Picks the chrome from the live pathname. Layouts don't re-render on
// client navigation, so the choice can't be made on the server. While a
// navigation is on its way, the destination's skeleton stands in for the
// page (kept mounted, only hidden).
export function SiteShell({
	lang,
	site,
	footer,
	checkout,
	children,
}: SiteShellProps) {
	const step = checkoutStep(usePathname() ?? "", lang);
	const pendingPath = usePendingPath((from, to) =>
		hasOwnLoading(from, to, lang),
	);
	return (
		<>
			{step ? checkout[step] : site}
			{pendingPath && <RouteSkeleton pathname={pendingPath} lang={lang} />}
			<div className={pendingPath ? "hidden" : "contents"}>{children}</div>
			{!step && footer}
		</>
	);
}

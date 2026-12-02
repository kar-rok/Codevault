"use client";

import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { type CheckoutStep, checkoutStep } from "@/components/checkout/steps";

type SiteShellProps = {
	lang: string;
	site: ReactNode;
	footer: ReactNode;
	/** One pre-rendered checkout header per step. */
	checkout: Record<CheckoutStep, ReactNode>;
	children: ReactNode;
};

// Picks the chrome from the live pathname. Layouts don't re-render on
// client navigation, so the choice can't be made on the server.
export function SiteShell({
	lang,
	site,
	footer,
	checkout,
	children,
}: SiteShellProps) {
	const step = checkoutStep(usePathname() ?? "", lang);
	return (
		<>
			{step ? checkout[step] : site}
			{children}
			{!step && footer}
		</>
	);
}

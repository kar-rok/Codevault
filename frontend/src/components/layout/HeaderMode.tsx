"use client";

import {
	createContext,
	type ReactNode,
	type RefObject,
	use,
	useRef,
	useState,
} from "react";
import { usePhoneDevice } from "./PhoneDetect";

type HeaderMode = {
	/** null until measured; the md breakpoint decides meanwhile. */
	compact: boolean | null;
	setCompact: (compact: boolean) => void;
	/** The element whose width the header layout is measured against. */
	root: RefObject<HTMLDivElement | null>;
	/** Mode is fixed (forced, or a phone): nothing needs measuring. */
	locked: boolean;
};

const noop = () => {};
const HeaderModeContext = createContext<HeaderMode>({
	compact: null,
	setCompact: noop,
	root: { current: null },
	locked: false,
});

export function useHeaderMode() {
	return use(HeaderModeContext);
}

// Desktop vs mobile header ("mode"). Whoever knows what fits (today: search)
// calls setCompact; layout reads data-compact through the `compact` / `wide` /
// `auto-*` variants and the `header-mode` utility (spacing, sticky, gutters).
// Phones are always compact: `phone` is the server's answer, and the browser
// check (PhoneDetect) can still turn it on.
export function HeaderModeProvider({
	children,
	compact: forced,
	phone: phoneHint = false,
}: {
	children: ReactNode;
	compact?: boolean;
	phone?: boolean;
}) {
	const [measured, setCompact] = useState<boolean | null>(null);
	const root = useRef<HTMLDivElement>(null);
	const phone = usePhoneDevice(phoneHint);
	const compact = forced ?? (phone ? true : measured);
	const locked = forced !== undefined || phone;
	return (
		<HeaderModeContext value={{ compact, setCompact, root, locked }}>
			<div
				ref={root}
				className="header-mode"
				data-compact={compact === null ? "auto" : String(compact)}
			>
				{children}
			</div>
		</HeaderModeContext>
	);
}

"use client";

import {
	createContext,
	type ReactNode,
	type RefObject,
	use,
	useRef,
	useState,
} from "react";

type HeaderMode = {
	/** null until measured; the md breakpoint decides meanwhile. */
	compact: boolean | null;
	setCompact: (compact: boolean) => void;
	/** The element whose width the header layout is measured against. */
	root: RefObject<HTMLDivElement | null>;
};

const noop = () => {};
const HeaderModeContext = createContext<HeaderMode>({
	compact: null,
	setCompact: noop,
	root: { current: null },
});

export function useHeaderMode() {
	return use(HeaderModeContext);
}

// Desktop vs mobile header ("mode"). Whoever knows what fits (today: search)
// calls setCompact; layout reads data-compact through the `compact` / `wide` /
// `auto-*` variants and the `header-mode` utility (spacing, sticky, gutters).
export function HeaderModeProvider({
	children,
	compact: forced,
}: {
	children: ReactNode;
	compact?: boolean;
}) {
	const [measured, setCompact] = useState<boolean | null>(null);
	const root = useRef<HTMLDivElement>(null);
	const compact = forced ?? measured;
	return (
		<HeaderModeContext value={{ compact, setCompact, root }}>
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

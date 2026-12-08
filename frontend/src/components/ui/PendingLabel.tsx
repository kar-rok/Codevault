import { LoaderCircle } from "lucide-react";

// A control's label while its action runs: a small spinner and the
// "…ing" text, so the press shows on the control that was pressed.
export function PendingLabel({
	pending,
	label,
	pendingLabel,
}: {
	pending: boolean;
	label: string;
	pendingLabel: string;
}) {
	if (!pending) return label;
	return (
		<span className="inline-flex items-center gap-2">
			<LoaderCircle
				aria-hidden="true"
				className="size-4 animate-spin motion-reduce:animate-none"
			/>
			{pendingLabel}
		</span>
	);
}

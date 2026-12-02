import { Gamepad2 } from "lucide-react";

// Product thumbnail placeholder until product images exist.
export function LineThumb({ className = "size-14" }: { className?: string }) {
	return (
		<span
			aria-hidden="true"
			className={`flex shrink-0 items-center justify-center rounded bg-surface-2 text-muted ${className}`}
		>
			<Gamepad2 className="size-1/2" />
		</span>
	);
}

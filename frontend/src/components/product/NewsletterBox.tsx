import { Button } from "@/components/ui/Button";
import type { Dictionary } from "@/i18n/dictionaries";

// Static mock: no subscription backend yet, so the form never submits.
export function NewsletterBox({
	labels,
}: {
	labels: Dictionary["product"]["newsletter"];
}) {
	return (
		<div className="flex flex-col gap-3 rounded bg-surface-2 p-5">
			<p className="text-lg font-extrabold">{labels.title}</p>
			<p className="text-sm text-muted-2">{labels.body}</p>
			<div className="flex flex-col gap-2">
				<input
					type="email"
					aria-label={labels.placeholder}
					placeholder={labels.placeholder}
					className="h-10 min-w-0 rounded-control bg-card px-3 text-sm placeholder:text-muted"
				/>
				<Button>{labels.submit}</Button>
			</div>
		</div>
	);
}

type PaymentBarProps = { label: string };

// Payment logos are placeholders until we have licensed assets.
export function PaymentBar({ label }: PaymentBarProps) {
	return (
		<section aria-label={label} className="bg-pay-bar">
			<div className="flex flex-wrap justify-center gap-3 page-x py-4">
				{Array.from({ length: 10 }, (_, i) => (
					<span
						// biome-ignore lint/suspicious/noArrayIndexKey: static placeholders
						key={i}
						aria-hidden="true"
						className="h-6 w-14 rounded-sm bg-muted-2"
					/>
				))}
			</div>
		</section>
	);
}

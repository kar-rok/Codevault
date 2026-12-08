// Always shown, above every page's header: the store is a mock.
export function MockBanner({ text }: { text: string }) {
	return (
		<div
			role="note"
			className="bg-card page-x py-1.5 text-center text-xs text-muted-2"
		>
			{text}
		</div>
	);
}

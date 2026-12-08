import { CoverImage } from "@/components/ui/CoverImage";

// Cart line cover; the product name sits right next to it, so it is decorative.
export function LineThumb({
	imageKey = null,
	className = "size-14",
}: {
	imageKey?: string | null;
	className?: string;
}) {
	return (
		<CoverImage
			imageKey={imageKey}
			name=""
			decorative
			className={`rounded ${className}`}
		/>
	);
}

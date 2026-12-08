import { Gamepad2 } from "lucide-react";
import Image from "next/image";
import { assetURL } from "@/lib/assets/url";

// IGDB's t_cover_big size: the stored covers are this big.
const COVER_WIDTH = 264;
const COVER_HEIGHT = 352;

type CoverImageProps = {
	imageKey: string | null;
	/** Product name, used as alt text unless the image is decorative. */
	name: string;
	/** Set where the name is shown right next to the image. */
	decorative?: boolean;
	/** Sizes the box; the image fills it. */
	className?: string;
};

// Covers are already WebP at their display size, so Vercel optimisation is skipped.
export function CoverImage({
	imageKey,
	name,
	decorative = false,
	className = "",
}: CoverImageProps) {
	const src = assetURL(imageKey);
	if (!src) {
		return (
			<span
				aria-hidden="true"
				className={`flex shrink-0 items-center justify-center bg-surface-2 text-muted ${className}`}
			>
				<Gamepad2 className="size-1/2 max-h-16 max-w-16" />
			</span>
		);
	}
	return (
		<Image
			src={src}
			alt={decorative ? "" : name}
			width={COVER_WIDTH}
			height={COVER_HEIGHT}
			unoptimized
			className={`shrink-0 bg-surface-2 object-cover ${className}`}
		/>
	);
}

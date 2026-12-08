import Image from "next/image";

type AvatarSize = "sm" | "md" | "lg";

const sizes: Record<AvatarSize, { box: string; text: string; px: number }> = {
	sm: { box: "size-6", text: "text-xs", px: 24 },
	md: { box: "size-8", text: "text-sm", px: 32 },
	lg: { box: "size-16", text: "text-2xl", px: 64 },
};

type AvatarProps = {
	name: string;
	/** Used for the initial when the name is empty. */
	email?: string;
	image: string | null;
	size?: AvatarSize;
};

// Decorative: the user's name is always shown next to it.
export function Avatar({ name, email = "", image, size = "md" }: AvatarProps) {
	const { box, text, px } = sizes[size];
	const shape = `${box} shrink-0 overflow-hidden rounded-full bg-surface`;
	if (image) {
		return (
			<span aria-hidden="true" className={`block ${shape}`}>
				<Image
					src={image}
					alt=""
					width={px}
					height={px}
					unoptimized
					className="size-full object-cover"
				/>
			</span>
		);
	}
	return (
		<span
			aria-hidden="true"
			className={`flex items-center justify-center font-bold ${text} ${shape}`}
		>
			{initial(name, email)}
		</span>
	);
}

function initial(name: string, email: string) {
	const source = name.trim() || email.split("@")[0];
	// Array.from splits by code point, so an emoji is not cut in half.
	return (Array.from(source)[0] ?? "").toUpperCase();
}

type LogoProps = { label: string };

// Placeholder wordmark until the brand has a real logo. Smaller in the
// mobile header so the icons fit on a 360px screen.
export function Logo({ label }: LogoProps) {
	return (
		<span
			role="img"
			aria-label={label}
			className="flex items-center gap-2 text-[1.75rem] font-extrabold tracking-tight compact:gap-1.5 compact:text-xl auto-sm:gap-1.5 auto-sm:text-xl"
		>
			<svg
				aria-hidden="true"
				viewBox="0 0 24 24"
				className="size-8 compact:size-6 auto-sm:size-6"
			>
				<rect
					x="2"
					y="2"
					width="20"
					height="20"
					rx="6"
					className="fill-primary"
				/>
				<circle cx="12" cy="12" r="4.5" className="fill-bg-1" />
			</svg>
			<span aria-hidden="true">codevault</span>
		</span>
	);
}

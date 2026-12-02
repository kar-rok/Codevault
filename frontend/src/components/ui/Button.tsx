import type { ComponentProps } from "react";

export type ButtonVariant = "primary" | "outline";
export type ButtonSize = "sm" | "md";

export type ButtonProps = ComponentProps<"button"> & {
	variant?: ButtonVariant;
	size?: ButtonSize;
};

const baseClasses =
	"inline-flex items-center justify-center rounded-control font-bold whitespace-nowrap transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:opacity-50";

const variantClasses: Record<ButtonVariant, string> = {
	primary: "bg-primary text-primary-foreground",
	outline: "border border-white bg-transparent text-foreground",
};

const sizeClasses: Record<ButtonSize, string> = {
	sm: "h-8 px-3 text-sm",
	md: "h-10 px-5 text-sm",
};

// Shared so links can look like buttons.
export function buttonClasses(
	variant: ButtonVariant = "primary",
	size: ButtonSize = "md",
	className?: string,
) {
	return [baseClasses, variantClasses[variant], sizeClasses[size], className]
		.filter(Boolean)
		.join(" ");
}

export function Button({
	variant = "primary",
	size = "md",
	type = "button",
	className,
	...props
}: ButtonProps) {
	return (
		<button
			type={type}
			className={buttonClasses(variant, size, className)}
			{...props}
		/>
	);
}

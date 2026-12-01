import type { ComponentProps } from "react";

type ButtonVariant = "primary" | "secondary";
type ButtonSize = "sm" | "md";

export type ButtonProps = ComponentProps<"button"> & {
	variant?: ButtonVariant;
	size?: ButtonSize;
};

const baseClasses =
	"inline-flex items-center justify-center rounded-control font-medium transition-opacity hover:opacity-90 disabled:pointer-events-none disabled:opacity-50";

const variantClasses: Record<ButtonVariant, string> = {
	primary: "bg-primary text-primary-foreground",
	secondary: "bg-secondary text-secondary-foreground",
};

const sizeClasses: Record<ButtonSize, string> = {
	sm: "h-8 px-3 text-sm",
	md: "h-10 px-4 text-base",
};

export function Button({
	variant = "primary",
	size = "md",
	type = "button",
	className,
	...props
}: ButtonProps) {
	const classes = [
		baseClasses,
		variantClasses[variant],
		sizeClasses[size],
		className,
	]
		.filter(Boolean)
		.join(" ");
	return <button type={type} className={classes} {...props} />;
}

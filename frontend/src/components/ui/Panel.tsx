import type { ComponentProps } from "react";

type PanelProps = Omit<ComponentProps<"section">, "ref"> & {
	as?: "section" | "div" | "aside";
};

// A card panel (the `panel` utility) that stands out from the page background.
export function Panel({
	as: Tag = "section",
	className = "",
	...props
}: PanelProps) {
	return <Tag className={`panel ${className}`} {...props} />;
}

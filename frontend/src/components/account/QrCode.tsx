import { encode } from "uqr";

// Drawn from uqr's module grid, so no generated markup is injected.
export function QrCode({ value, label }: { value: string; label: string }) {
	const { size, data } = encode(value, { border: 2 });
	const path = data
		.flatMap((row, y) => row.map((on, x) => (on ? `M${x} ${y}h1v1h-1z` : "")))
		.join("");
	return (
		<svg
			role="img"
			aria-label={label}
			viewBox={`0 0 ${size} ${size}`}
			className="h-48 w-48 rounded-control bg-white"
			shapeRendering="crispEdges"
		>
			<path d={path} fill="#000" />
		</svg>
	);
}

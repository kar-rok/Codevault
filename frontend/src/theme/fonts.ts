import localFont from "next/font/local";

// Metropolis (Unlicense). No monospace cut exists, so prices use tabular-nums.
export const metropolis = localFont({
	src: [
		{ path: "../app/fonts/Metropolis-Regular.woff2", weight: "400" },
		{ path: "../app/fonts/Metropolis-SemiBold.woff2", weight: "600" },
		{ path: "../app/fonts/Metropolis-Bold.woff2", weight: "700" },
		{ path: "../app/fonts/Metropolis-ExtraBold.woff2", weight: "800" },
	],
	variable: "--font-metropolis",
	display: "swap",
});

// Phone detection. The layout asks the request (client hint, else the user
// agent); the browser check catches phones that send neither. Phones get the
// phone layout whatever their width or text size, which the header's fit
// measurement alone gets wrong (e.g. Samsung Internet with small text).

type HeaderReader = { get(name: string): string | null };

type ScreenReader = {
	matchMedia(query: string): { matches: boolean };
	screen: { width: number; height: number };
};

export const PHONE_TOUCH_QUERY = "(hover: none) and (pointer: coarse)";
// Phones top out below this on their short side; tablets start above it.
const PHONE_MAX_SHORT_SIDE = 768;

export function isPhoneRequest(headers: HeaderReader): boolean {
	const hint = headers.get("sec-ch-ua-mobile");
	if (hint === "?1") return true;
	// Android tablets drop "Mobile" from the user agent; phones keep it.
	const agent = headers.get("user-agent") ?? "";
	return /Mobi/.test(agent) && !/iPad|Tablet/.test(agent);
}

export function isPhoneScreen(view: ScreenReader): boolean {
	const shortSide = Math.min(view.screen.width, view.screen.height);
	return (
		view.matchMedia(PHONE_TOUCH_QUERY).matches &&
		shortSide < PHONE_MAX_SHORT_SIDE
	);
}

"use client";

import { useEffect, useSyncExternalStore } from "react";
import { isPhoneScreen } from "@/lib/device";

const isPhoneMarked = () => document.documentElement.dataset.device === "phone";

function subscribe(onChange: () => void) {
	const observer = new MutationObserver(onChange);
	observer.observe(document.documentElement, {
		attributes: true,
		attributeFilter: ["data-device"],
	});
	return () => observer.disconnect();
}

// Whether <html data-device="phone"> is set: by the server from the request,
// or later by PhoneDetect. `server` is the layout's answer, for the first render.
export function usePhoneDevice(server: boolean): boolean {
	return useSyncExternalStore(subscribe, isPhoneMarked, () => server);
}

// Browser fallback for phones whose request did not say so (no client hint,
// unusual user agent): a touch-only screen with a phone-sized short side.
export function PhoneDetect() {
	useEffect(() => {
		if (isPhoneScreen(window))
			document.documentElement.dataset.device = "phone";
	}, []);
	return null;
}

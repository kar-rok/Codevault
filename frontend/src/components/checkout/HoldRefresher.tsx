"use client";

import { useEffect } from "react";
import { refreshHold } from "@/app/actions/hold";

// Extends the cart's hold while a provider page is open, so a slow approval
// doesn't lose its keys.
export function HoldRefresher() {
	useEffect(() => {
		refreshHold();
	}, []);
	return null;
}

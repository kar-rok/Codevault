"use client";

import Script from "next/script";
import {
	type Ref,
	useEffect,
	useImperativeHandle,
	useRef,
	useState,
} from "react";

type TurnstileApi = {
	render: (
		el: HTMLElement,
		opts: { sitekey: string; callback?: (token: string) => void },
	) => string | undefined;
	reset: (widgetId: string) => void;
	remove: (widgetId: string) => void;
};

declare global {
	interface Window {
		turnstile?: TurnstileApi;
	}
}

export type TurnstileHandle = { reset: () => void };

type TurnstileProps = {
	siteKey: string;
	/** Called with each solved challenge's token. */
	onToken?: (token: string) => void;
	ref?: Ref<TurnstileHandle>;
};

// Cloudflare Turnstile. Inside a form the widget also adds its hidden
// cf-turnstile-response input. Explicit render: implicit rendering only scans
// the page when the script first loads, so a widget reached by client-side
// navigation stayed empty. One effect owns render and remove, so Strict Mode's
// re-run leaves exactly one widget (next/script's onReady fires once per mount).
export function Turnstile({ siteKey, onToken, ref }: TurnstileProps) {
	const box = useRef<HTMLDivElement>(null);
	const widgetId = useRef<string | undefined>(undefined);
	const [scriptReady, setScriptReady] = useState(false);
	const latestOnToken = useRef(onToken);
	latestOnToken.current = onToken;

	useImperativeHandle(ref, () => ({
		reset: () => {
			if (widgetId.current) window.turnstile?.reset(widgetId.current);
		},
	}));

	useEffect(() => {
		const el = box.current;
		if (!scriptReady || !window.turnstile || !el) return;
		const id = window.turnstile.render(el, {
			sitekey: siteKey,
			callback: (token) => latestOnToken.current?.(token),
		});
		widgetId.current = id;
		return () => {
			if (id) window.turnstile?.remove(id);
			widgetId.current = undefined;
		};
	}, [scriptReady, siteKey]);

	return (
		<>
			<Script
				src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
				strategy="afterInteractive"
				onReady={() => setScriptReady(true)}
			/>
			<div ref={box} />
		</>
	);
}

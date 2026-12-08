// Control characters (C0 and DEL), the same set the backend's protovalidate
// patterns refuse. `allowLines` lets tab, LF and CR through, for message bodies.
export function hasControlChars(value: string, allowLines = false): boolean {
	for (let i = 0; i < value.length; i++) {
		const c = value.charCodeAt(i);
		if (allowLines && (c === 9 || c === 10 || c === 13)) continue;
		if (c < 32 || c === 127) return true;
	}
	return false;
}

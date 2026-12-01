// Shared by server and client components: plain helpers, no "use client".

// Replaces {country} in copy with the name in bold.
export function withCountry(copy: string, country: string) {
	const [before, after = ""] = copy.split("{country}");
	return (
		<>
			{before}
			<strong>{country}</strong>
			{after}
		</>
	);
}

export function countryName(lang: string, code: string) {
	try {
		return new Intl.DisplayNames([lang], { type: "region" }).of(code) ?? code;
	} catch {
		return code;
	}
}

import "server-only";
import type en from "./dictionaries/en.json";

export const locales = ["en"] as const;
export type Locale = (typeof locales)[number];
export type Dictionary = typeof en;

const dictionaries: Record<Locale, () => Promise<Dictionary>> = {
	en: () => import("./dictionaries/en.json").then((m) => m.default),
};

export function hasLocale(value: string): value is Locale {
	return (locales as readonly string[]).includes(value);
}

export function getDictionary(locale: Locale): Promise<Dictionary> {
	return dictionaries[locale]();
}

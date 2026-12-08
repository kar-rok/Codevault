// Values for the isolated audit stack. All fake; keep in step with stack.sh.
export const AUDIT = {
	base: "http://localhost:3130",
	databaseUrl:
		"postgres://codevault:codevault@localhost:55432/codevault?sslmode=disable",
	authSecret: "audit-only-not-a-real-secret-0123456789abcdef",
	composeProject: "cv-audit",
	composeFile: new URL("./compose.yml", import.meta.url).pathname,
	outDir: new URL("../../.audit/", import.meta.url).pathname,
	chrome: "/usr/bin/google-chrome-stable",
} as const;

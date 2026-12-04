// One shared mock account: typing its address on the login form signs in at
// once, with no email. Every visitor who does so sees the same account.
export const DEMO_EMAIL = "test@codevault";
export const DEMO_NAME = "Test user";

export const isDemoEmail = (email: string) =>
	email.trim().toLowerCase() === DEMO_EMAIL;

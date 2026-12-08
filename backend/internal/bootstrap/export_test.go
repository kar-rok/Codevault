package bootstrap

// WithSeedText makes Run load seed instead of the embedded seed.sql.
func WithSeedText(opts Options, seed string) Options {
	opts.seedText = seed
	return opts
}

// SeedHash exposes seedHash to the external test package.
var SeedHash = seedHash

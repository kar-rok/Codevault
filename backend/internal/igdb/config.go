package igdb

// Config is what the backfill needs: Twitch app credentials for IGDB and
// the asset bucket the covers go to.
type Config struct {
	TwitchClientID     string
	TwitchClientSecret string
	R2                 R2Config
}

// ConfigFromEnv reads TWITCH_CLIENT_ID, TWITCH_CLIENT_SECRET and the R2_*
// variables. ok is false when a group is incomplete; reason names the group,
// never a value.
func ConfigFromEnv(getenv func(string) string) (cfg Config, ok bool, reason string) {
	cfg = Config{
		TwitchClientID:     getenv("TWITCH_CLIENT_ID"),
		TwitchClientSecret: getenv("TWITCH_CLIENT_SECRET"),
		R2: R2Config{
			Endpoint:        getenv("R2_ENDPOINT"),
			AccessKeyID:     getenv("R2_ACCESS_KEY_ID"),
			SecretAccessKey: getenv("R2_SECRET_ACCESS_KEY"),
			Bucket:          getenv("R2_BUCKET"),
		},
	}
	twitch := cfg.TwitchClientID != "" && cfg.TwitchClientSecret != ""
	r2 := cfg.R2.Endpoint != "" && cfg.R2.AccessKeyID != "" && cfg.R2.SecretAccessKey != "" && cfg.R2.Bucket != ""
	switch {
	case !twitch && !r2:
		return Config{}, false, "twitch and r2 keys missing"
	case !twitch:
		return Config{}, false, "twitch keys missing"
	case !r2:
		return Config{}, false, "r2 keys missing"
	}
	return cfg, true, ""
}

// Package dbfiles embeds the SQL migrations and mock seed so the backend
// binary can bootstrap its own database.
package dbfiles

import (
	"embed"
	"io/fs"
)

//go:embed migrations/*.sql
var embeddedMigrations embed.FS

// Migrations has the goose *.sql files at its root.
var Migrations fs.FS

// Seed is seed/seed.sql, which carries its own BEGIN/COMMIT.
//
//go:embed seed/seed.sql
var Seed string

func init() {
	sub, err := fs.Sub(embeddedMigrations, "migrations")
	if err != nil {
		panic(err)
	}
	Migrations = sub
}

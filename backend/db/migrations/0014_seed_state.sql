-- +goose Up
CREATE TABLE seed_state (
    id boolean PRIMARY KEY DEFAULT true CHECK (id),
    sha256 text NOT NULL,
    seeded_at timestamptz NOT NULL DEFAULT now()
);
-- +goose Down
DROP TABLE seed_state;

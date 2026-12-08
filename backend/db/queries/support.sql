-- name: CreateTicket :one
INSERT INTO support_tickets (public_id, user_id, subject, status, created_at, updated_at)
VALUES (sqlc.arg(public_id), sqlc.arg(user_id), sqlc.arg(subject), sqlc.arg(status),
        sqlc.arg(created_at), sqlc.arg(created_at))
RETURNING *;

-- name: AddTicketMessage :exec
INSERT INTO ticket_messages (ticket_id, author, body, created_at)
VALUES (sqlc.arg(ticket_id), sqlc.arg(author), sqlc.arg(body), sqlc.arg(created_at));

-- name: ListTickets :many
SELECT * FROM support_tickets WHERE user_id = sqlc.arg(user_id)
ORDER BY updated_at DESC, public_id DESC;

-- name: GetTicket :one
SELECT * FROM support_tickets WHERE public_id = sqlc.arg(public_id) AND user_id = sqlc.arg(user_id);

-- name: LockTicket :one
SELECT * FROM support_tickets WHERE public_id = sqlc.arg(public_id) AND user_id = sqlc.arg(user_id) FOR UPDATE;

-- name: ListTicketMessages :many
SELECT * FROM ticket_messages WHERE ticket_id = sqlc.arg(ticket_id)
ORDER BY created_at, _id;

-- name: SetTicketStatus :exec
UPDATE support_tickets SET status = sqlc.arg(status), updated_at = sqlc.arg(updated_at)
WHERE _id = sqlc.arg(ticket_id);

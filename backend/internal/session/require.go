package session

import (
	"context"

	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/status"

	"github.com/Trol/Codevault/backend/internal/clientauth"
)

// RequireUser returns the signed-in user of a frontend call:
// PERMISSION_DENIED for any other client, UNAUTHENTICATED without a session.
func RequireUser(ctx context.Context) (string, error) {
	if c, ok := clientauth.ClientFrom(ctx); ok && c.Role != clientauth.RoleFrontend {
		return "", status.Error(codes.PermissionDenied, "permission denied")
	}
	userID, ok := UserFrom(ctx)
	if !ok {
		return "", status.Error(codes.Unauthenticated, "sign in required")
	}
	return userID, nil
}

package igdb

import (
	"bytes"
	"context"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/credentials"
	"github.com/aws/aws-sdk-go-v2/service/s3"
)

const (
	coverURLFormat = "https://images.igdb.com/igdb/image/upload/t_cover_big/%s.webp"
	// Cover keys are per slug and never change, so caches may keep them forever.
	immutableCacheControl = "public, max-age=31536000, immutable"
	maxCoverBytes         = 2 << 20
)

var imageIDPattern = regexp.MustCompile(`^[a-z0-9]+$`)

// ErrUnusableCover marks a cover that is malformed, too large or not WebP:
// asking again won't change it.
var ErrUnusableCover = errors.New("unusable cover")

// FetchCover downloads a cover and checks it really is WebP, so nothing else
// is ever served from the asset domain.
func FetchCover(ctx context.Context, doer Doer, imageID string) ([]byte, error) {
	if !imageIDPattern.MatchString(imageID) {
		return nil, fmt.Errorf("cover: bad image id %q: %w", imageID, ErrUnusableCover)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, fmt.Sprintf(coverURLFormat, imageID), nil)
	if err != nil {
		return nil, fmt.Errorf("cover %s: %w", imageID, err)
	}
	resp, err := doer.Do(req)
	if err != nil {
		return nil, fmt.Errorf("cover %s: %w", imageID, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("cover %s: %w", imageID, &StatusError{Code: resp.StatusCode})
	}
	body, err := io.ReadAll(io.LimitReader(resp.Body, maxCoverBytes+1))
	if err != nil {
		return nil, fmt.Errorf("cover %s: %w", imageID, err)
	}
	if len(body) > maxCoverBytes {
		return nil, fmt.Errorf("cover %s: larger than %d bytes: %w", imageID, maxCoverBytes, ErrUnusableCover)
	}
	if !isWebP(body) {
		return nil, fmt.Errorf("cover %s: not a WebP image: %w", imageID, ErrUnusableCover)
	}
	return body, nil
}

func isWebP(b []byte) bool {
	return len(b) >= 12 && bytes.Equal(b[0:4], []byte("RIFF")) && bytes.Equal(b[8:12], []byte("WEBP"))
}

// Uploader stores an object in the asset bucket.
type Uploader interface {
	Put(ctx context.Context, key string, body []byte, contentType string) error
}

// R2Config is the bucket access shared with the frontend's R2_* variables.
type R2Config struct {
	Endpoint        string
	AccessKeyID     string
	SecretAccessKey string
	Bucket          string
}

type s3Uploader struct {
	client *s3.Client
	bucket string
}

// NewR2Uploader stores objects in cfg's bucket over the S3 API.
func NewR2Uploader(cfg R2Config) Uploader {
	return newS3Uploader(cfg)
}

func newS3Uploader(cfg R2Config) *s3Uploader {
	client := s3.New(s3.Options{
		BaseEndpoint: aws.String(cfg.Endpoint),
		// R2 ignores the region; the SDK still requires one.
		Region:      "auto",
		Credentials: credentials.NewStaticCredentialsProvider(cfg.AccessKeyID, cfg.SecretAccessKey, ""),
		// MinIO serves buckets by path, not by subdomain.
		UsePathStyle: true,
		// Only send checksums the API requires: R2 and MinIO differ on the optional ones.
		RequestChecksumCalculation: aws.RequestChecksumCalculationWhenRequired,
	})
	return &s3Uploader{client: client, bucket: cfg.Bucket}
}

func (u *s3Uploader) Put(ctx context.Context, key string, body []byte, contentType string) error {
	_, err := u.client.PutObject(ctx, &s3.PutObjectInput{
		Bucket:       aws.String(u.bucket),
		Key:          aws.String(key),
		Body:         bytes.NewReader(body),
		ContentType:  aws.String(contentType),
		CacheControl: aws.String(immutableCacheControl),
	})
	if err != nil {
		return fmt.Errorf("upload %s: %w", key, err)
	}
	return nil
}

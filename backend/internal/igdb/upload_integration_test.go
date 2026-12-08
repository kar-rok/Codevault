//go:build integration

package igdb

import (
	"bytes"
	"context"
	"errors"
	"os"
	"path/filepath"
	"testing"
	"time"

	"github.com/aws/aws-sdk-go-v2/aws"
	"github.com/aws/aws-sdk-go-v2/service/s3"
	"github.com/aws/aws-sdk-go-v2/service/s3/types"
	"github.com/testcontainers/testcontainers-go"
	"github.com/testcontainers/testcontainers-go/wait"
)

// The same MinIO build docker-compose.yml runs in dev (upstream images are gone).
const minioImage = "bitnamilegacy/minio:2025.5.24-debian-12-r5"

// startMinIO runs a throwaway MinIO with an empty bucket and returns its config.
func startMinIO(t *testing.T) R2Config {
	t.Helper()
	ctx := context.Background()
	ctr, err := testcontainers.Run(ctx, minioImage,
		testcontainers.WithEnv(map[string]string{"MINIO_ROOT_USER": "minioadmin", "MINIO_ROOT_PASSWORD": "minioadmin"}),
		testcontainers.WithExposedPorts("9000/tcp"),
		// "ready", not "live": live answers before the S3 API accepts writes,
		// which loses the race when the whole integration suite shares the CPU.
		testcontainers.WithWaitStrategyAndDeadline(2*time.Minute,
			wait.ForHTTP("/minio/health/ready").WithPort("9000/tcp")))
	if err != nil {
		t.Fatalf("start minio: %v", err)
	}
	t.Cleanup(func() { _ = ctr.Terminate(context.Background()) })
	endpoint, err := ctr.PortEndpoint(ctx, "9000/tcp", "http")
	if err != nil {
		t.Fatal(err)
	}
	cfg := R2Config{Endpoint: endpoint, AccessKeyID: "minioadmin", SecretAccessKey: "minioadmin", Bucket: "codevault-assets"}
	// With the whole integration suite sharing the CPU, the first writes can
	// still fail after "ready" (seen in a full run). Retry until the deadline.
	client := newS3Uploader(cfg).client
	deadline := time.Now().Add(2 * time.Minute)
	for {
		_, err := client.CreateBucket(ctx, &s3.CreateBucketInput{Bucket: aws.String(cfg.Bucket)})
		// An attempt the restart cut off may still have created it.
		var owned *types.BucketAlreadyOwnedByYou
		if err == nil || errors.As(err, &owned) {
			return cfg
		}
		if time.Now().After(deadline) {
			t.Fatalf("create bucket: %v", err)
		}
		time.Sleep(time.Second)
	}
}

func TestUploadWritesCoverWithImmutableCacheHeader(t *testing.T) {
	ctx := context.Background()
	cfg := startMinIO(t)
	up := newS3Uploader(cfg)
	cover, err := os.ReadFile(filepath.Join("testdata", "cover.webp"))
	if err != nil {
		t.Fatal(err)
	}

	if err := up.Put(ctx, "covers/test-slug.webp", cover, "image/webp"); err != nil {
		t.Fatal(err)
	}

	obj, err := up.client.GetObject(ctx, &s3.GetObjectInput{Bucket: aws.String(cfg.Bucket), Key: aws.String("covers/test-slug.webp")})
	if err != nil {
		t.Fatal(err)
	}
	defer obj.Body.Close()
	if got := aws.ToString(obj.CacheControl); got != "public, max-age=31536000, immutable" {
		t.Errorf("Cache-Control = %q", got)
	}
	if got := aws.ToString(obj.ContentType); got != "image/webp" {
		t.Errorf("Content-Type = %q", got)
	}
	var body bytes.Buffer
	if _, err := body.ReadFrom(obj.Body); err != nil {
		t.Fatal(err)
	}
	if !bytes.Equal(body.Bytes(), cover) {
		t.Error("stored bytes differ")
	}
}

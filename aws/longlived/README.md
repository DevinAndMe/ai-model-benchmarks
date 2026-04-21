# Long-lived infrastructure

Deploy once, leave running. Holds the public S3 bucket that serves
screenshots and short MP4 clips linked from benchmark results.

## Deploy

```
cd aws/longlived
sam deploy --guided
```

Pick a stack name like `johanna-benchmarks-longlived` on first run; after that
just `sam deploy` will reuse the `samconfig.toml` it generates.

## What it creates

- `johanna-benchmarks-assets` — public S3 bucket with CORS open for PUT/GET so
  the admin UI (running in `next dev` on your laptop) can upload directly.
  Bucket policy allows anonymous `s3:GetObject`, so files are accessible via
  `https://johanna-benchmarks-assets.s3.amazonaws.com/<key>` without signing.

## What it does NOT create

- IAM users or roles — admin uploads use your local AWS credentials
  (`~/.aws/credentials` or env vars in `frontend/.env`). The prod build of the
  dashboard omits upload UI entirely (gated on `NODE_ENV === "development"`).
- Lambda / API Gateway — the Next.js server performs S3 multipart upload
  operations directly using the AWS SDK.

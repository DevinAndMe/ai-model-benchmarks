# AWS Infrastructure

SAM templates for deploying the backend pieces this project needs.

- `longlived/` — deploy once, forget. Holds the public S3 bucket used to host screenshots / short MP4 clips linked from benchmark results.
- `api/` — reserved for future Lambda/API needs. Not used yet; the Next.js admin app runs locally (dev mode only) and uploads to S3 directly using AWS credentials from `frontend/.env`.

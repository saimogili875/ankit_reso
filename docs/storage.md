# Cloudflare R2 Storage Configuration & Lifecycle Rules

## Required Environment Variables
- `R2_ACCOUNT_ID`: Cloudflare account ID
- `R2_ACCESS_KEY_ID` / `R2_SECRET_ACCESS_KEY`: R2 S3 API token credentials
- `R2_BUCKET_NAME`: Private bucket for course PDFs, original videos, HLS segments, and book PDFs
- `R2_PUBLIC_BUCKET_NAME`: Public bucket for course thumbnails, book covers, and doubt images
- `R2_PUBLIC_URL`: Public CDN/R2 custom domain (e.g. `https://pub-xxx.r2.dev` or `https://cdn.adepteduverse.com`). Required when `DEBUG=False` (system check `storage.E001`).

## R2 Dashboard Lifecycle Rule (Required)
In the Cloudflare R2 Dashboard for both the private and public buckets, add a lifecycle rule:
- **Rule name**: `abort-incomplete-multipart-uploads`
- **Prefix**: *(all objects / empty)*
- **Action**: **Abort incomplete multipart uploads** after **1 day**

This pairs with the Celery Beat task `apps.content.tasks.cleanup_orphan_uploads` (runs daily at 03:00 IST/UTC) to purge abandoned `UPLOADED` video rows and any orphan parts older than 24 hours.

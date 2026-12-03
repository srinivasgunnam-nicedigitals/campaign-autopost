#!/bin/sh
# One-shot on every `up`: creates the private media bucket, and the MinIO user the app signs
# with, which may only read, write and delete objects in that bucket. The root keys stay with
# MinIO and the backup job.
set -eu

for name in S3_ENDPOINT S3_ACCESS_KEY S3_SECRET_KEY S3_BUCKET S3_APP_ACCESS_KEY S3_APP_SECRET_KEY; do
  eval "value=\${$name:-}"
  case "$value" in
    '') echo "bucket-init: missing environment variable $name" >&2; exit 2 ;;
    change-me*) echo "bucket-init: $name still has its placeholder value" >&2; exit 2 ;;
  esac
done
case "${PGPASSWORD:-}" in
  change-me*) echo "bucket-init: POSTGRES_PASSWORD still has its placeholder value" >&2; exit 2 ;;
esac
if [ "$S3_APP_ACCESS_KEY" = "$S3_ACCESS_KEY" ]; then
  echo "bucket-init: S3_APP_ACCESS_KEY must differ from S3_ACCESS_KEY" >&2
  exit 2
fi

work="$(mktemp -d)"
mcq() { mc --config-dir "$work" --quiet "$@"; }

mcq alias set src "$S3_ENDPOINT" "$S3_ACCESS_KEY" "$S3_SECRET_KEY" >/dev/null
mcq mb --ignore-existing "src/$S3_BUCKET"

cat > "$work/policy.json" <<POLICY
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": ["s3:GetObject", "s3:PutObject", "s3:DeleteObject"],
      "Resource": ["arn:aws:s3:::$S3_BUCKET/*"]
    }
  ]
}
POLICY
mcq admin user add src "$S3_APP_ACCESS_KEY" "$S3_APP_SECRET_KEY" >/dev/null
mcq admin policy create src cap-app "$work/policy.json" >/dev/null
# Attaching a policy that is already attached is an error, so check the user before failing.
mcq admin policy attach src cap-app --user "$S3_APP_ACCESS_KEY" >/dev/null 2>&1 ||
  mcq admin user info src "$S3_APP_ACCESS_KEY" | grep -q cap-app
rm -rf "$work"
echo "bucket-init: ready"

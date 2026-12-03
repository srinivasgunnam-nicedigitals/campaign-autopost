import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface Storage {
  putObject(key: string, body: Buffer | Uint8Array, contentType: string): Promise<void>;
  getObject(key: string): Promise<Buffer>;
  /** URL signed against S3_PUBLIC_ENDPOINT so Meta can fetch it from outside. */
  presignGet(key: string, ttlSeconds: number): Promise<string>;
  /** Idempotent: deleting a missing key succeeds. */
  deleteObject(key: string): Promise<void>;
}

export interface StorageConfig {
  S3_ENDPOINT: string;
  S3_PUBLIC_ENDPOINT: string;
  S3_ACCESS_KEY: string;
  S3_SECRET_KEY: string;
  S3_BUCKET: string;
}

// The media host is same-site with the app, so an object must never render as a page:
// only the media types we produce are shown inline, everything else downloads.
const INLINE = new Set(['image/jpeg', 'video/mp4', 'video/quicktime']);

export function createStorage(env: StorageConfig): Storage {
  const make = (endpoint: string) =>
    new S3Client({
      endpoint,
      region: 'us-east-1',
      forcePathStyle: true,
      credentials: { accessKeyId: env.S3_ACCESS_KEY, secretAccessKey: env.S3_SECRET_KEY },
    });
  const internal = make(env.S3_ENDPOINT);
  // The host is part of the signature, so presigning needs a client on the public endpoint.
  const external = make(env.S3_PUBLIC_ENDPOINT);
  return {
    async putObject(key, body, contentType) {
      await internal.send(
        new PutObjectCommand({
          Bucket: env.S3_BUCKET,
          Key: key,
          Body: body,
          ContentType: contentType,
          ContentDisposition: INLINE.has(contentType) ? 'inline' : 'attachment',
        }),
      );
    },
    async getObject(key) {
      const res = await internal.send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
      if (!res.Body) throw new Error('stored object has no body');
      return Buffer.from(await res.Body.transformToByteArray());
    },
    presignGet(key, ttlSeconds) {
      return getSignedUrl(external, new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }), {
        expiresIn: ttlSeconds,
      });
    },
    async deleteObject(key) {
      await internal.send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
    },
  };
}

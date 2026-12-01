import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import type { Env } from './env.js';

export interface Storage {
  putObject(key: string, body: Buffer | Uint8Array, contentType: string): Promise<void>;
  /** URL signed against S3_PUBLIC_ENDPOINT so Meta can fetch it from outside. */
  presignGet(key: string, ttlSeconds: number): Promise<string>;
  /** Idempotent: deleting a missing key succeeds. */
  deleteObject(key: string): Promise<void>;
}

export function createStorage(
  env: Pick<
    Env,
    'S3_ENDPOINT' | 'S3_PUBLIC_ENDPOINT' | 'S3_ACCESS_KEY' | 'S3_SECRET_KEY' | 'S3_BUCKET'
  >,
): Storage {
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
        }),
      );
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

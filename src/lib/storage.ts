import { S3Client, PutObjectCommand, CreateBucketCommand, PutBucketPolicyCommand, HeadBucketCommand } from '@aws-sdk/client-s3';
import { env } from '../config/env';
import { v4 as uuid } from 'uuid';
import path from 'path';

const cfg = env.minio;

export const s3 = new S3Client({
  endpoint: cfg.endpoint,
  region: cfg.region,
  credentials: { accessKeyId: cfg.accessKey, secretAccessKey: cfg.secretKey },
  forcePathStyle: true,
});

export const bucketName = cfg.bucket;

let bucketReady = false;

export async function ensureBucket() {
  if (bucketReady) return;
  try {
    await s3.send(new HeadBucketCommand({ Bucket: bucketName }));
  } catch {
    try {
      await s3.send(new CreateBucketCommand({ Bucket: bucketName }));
    } catch (e) {
      // ignore if already exists
    }
  }
  // make bucket publicly readable
  try {
    const policy = {
      Version: '2012-10-17',
      Statement: [
        {
          Effect: 'Allow',
          Principal: '*',
          Action: ['s3:GetObject'],
          Resource: [`arn:aws:s3:::${bucketName}/*`],
        },
      ],
    };
    await s3.send(new PutBucketPolicyCommand({ Bucket: bucketName, Policy: JSON.stringify(policy) }));
  } catch {
    // policy may not be supported; ignore
  }
  bucketReady = true;
}

export function publicUrl(key: string) {
  const base = cfg.publicUrl.replace(/\/$/, '').replace(/:443$/, '').replace(/:80$/, '');
  return `${base}/${bucketName}/${key}`;
}

export async function uploadBuffer(buffer: Buffer, originalName: string, mimeType: string) {
  await ensureBucket();
  const ext = path.extname(originalName || '').toLowerCase() || '.jpg';
  const key = `${uuid()}${ext}`;
  await s3.send(new PutObjectCommand({
    Bucket: bucketName,
    Key: key,
    Body: buffer,
    ContentType: mimeType,
    ACL: 'public-read',
  }));
  return { key, url: publicUrl(key) };
}

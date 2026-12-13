import { PutObjectCommand, S3Client } from "@aws-sdk/client-s3"

// The school's S3 bucket (the same one the old welkin-backend used), for
// uploaded images. Files are served by their public CloudFront link
// (S3_PUBLIC_BASE_URL), which is what gets stored in the row.

let client: S3Client | null = null

function settings() {
  const bucket = process.env.S3_BUCKET_NAME
  const publicBase = process.env.S3_PUBLIC_BASE_URL
  if (!bucket || !publicBase || !process.env.AWS_ACCESS_KEY_ID || !process.env.AWS_SECRET_ACCESS_KEY) {
    throw new StorageNotConfiguredError()
  }
  return { bucket, publicBase: publicBase.replace(/\/+$/, "") }
}

export class StorageNotConfiguredError extends Error {
  constructor() {
    super("Image upload isn't set up on this server (S3 settings are missing).")
    this.name = "StorageNotConfiguredError"
  }
}

function s3(): S3Client {
  if (!client) {
    const endpoint = process.env.S3_ENDPOINT || undefined
    client = new S3Client({
      region: process.env.AWS_REGION || "ap-south-1",
      credentials: { accessKeyId: process.env.AWS_ACCESS_KEY_ID!, secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY! },
      ...(endpoint ? { endpoint, forcePathStyle: true } : {}),
    })
  }
  return client
}

/** Stores the bytes under `key`; returns the public link to them. */
export async function putPublicObject(key: string, body: Uint8Array, contentType: string): Promise<string> {
  const { bucket, publicBase } = settings()
  await s3().send(
    new PutObjectCommand({
      Bucket: bucket,
      Key: key,
      Body: body,
      ContentType: contentType,
      // Each upload gets a new random name, so it never changes - cache it long.
      CacheControl: "public, max-age=31536000, immutable",
    })
  )
  return `${publicBase}/${key.split("/").map(encodeURIComponent).join("/")}`
}

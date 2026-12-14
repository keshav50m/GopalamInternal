import "server-only";

import { GetObjectCommand, PutObjectCommand, S3Client } from "@aws-sdk/client-s3";

type R2Config = {
  bucketName: string;
  publicBaseUrl: string;
  client: S3Client;
};

let r2Config: R2Config | null = null;

const getRequiredEnvironmentVariable = (name: string) => {
  const value = process.env[name]?.trim();

  if (!value) {
    throw new Error(`Missing required R2 configuration: ${name}`);
  }

  return value;
};

const getR2Config = (): R2Config => {
  if (r2Config) return r2Config;

  const accountId = getRequiredEnvironmentVariable("R2_ACCOUNT_ID");
  const accessKeyId = getRequiredEnvironmentVariable("R2_ACCESS_KEY_ID");
  const secretAccessKey = getRequiredEnvironmentVariable("R2_SECRET_ACCESS_KEY");
  const bucketName = getRequiredEnvironmentVariable("R2_BUCKET_NAME");
  const publicBaseUrl = getRequiredEnvironmentVariable("R2_PUBLIC_BASE_URL").replace(
    /\/+$/,
    ""
  );

  const parsedPublicBaseUrl = new URL(publicBaseUrl);
  if (parsedPublicBaseUrl.protocol !== "https:") {
    throw new Error("R2_PUBLIC_BASE_URL must use HTTPS");
  }

  r2Config = {
    bucketName,
    publicBaseUrl,
    client: new S3Client({
      region: "auto",
      endpoint: `https://${accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId,
        secretAccessKey,
      },
    }),
  };

  return r2Config;
};

const buildPublicUrl = (publicBaseUrl: string, objectKey: string) =>
  `${publicBaseUrl}/${objectKey
    .split("/")
    .map((segment) => encodeURIComponent(segment))
    .join("/")}`;

export const uploadImageToR2 = async ({
  body,
  contentType,
  objectKey,
}: {
  body: Uint8Array;
  contentType: string;
  objectKey: string;
}) => {
  const { bucketName, client, publicBaseUrl } = getR2Config();

  await client.send(
    new PutObjectCommand({
      Bucket: bucketName,
      Key: objectKey,
      Body: body,
      ContentType: contentType,
    })
  );

  return {
    imageUrl: buildPublicUrl(publicBaseUrl, objectKey),
    objectKey,
  };
};

export const uploadPrivatePdfToR2 = async ({ body, objectKey }: { body: Uint8Array; objectKey: string }) => {
  const { client } = getR2Config();
  const bucketName = getRequiredEnvironmentVariable("R2_PRIVATE_BUCKET_NAME");
  await client.send(new PutObjectCommand({ Bucket: bucketName, Key: objectKey, Body: body, ContentType: "application/pdf", CacheControl: "private, no-store" }));
  return objectKey;
};

export const getPrivatePdfFromR2 = async (objectKey: string) => {
  const { client } = getR2Config();
  const bucketName = getRequiredEnvironmentVariable("R2_PRIVATE_BUCKET_NAME");
  const response = await client.send(new GetObjectCommand({ Bucket: bucketName, Key: objectKey }));
  if (!response.Body) throw new Error("Private PDF object has no body");
  return response.Body.transformToByteArray();
};

// Manufacturing uses the existing R2 image configuration and upload helper.
export function manufacturingImageBucket() {
  return getR2Config().bucketName;
}

export async function putManufacturingImage(body: Uint8Array, objectKey: string, contentType: string) {
  return uploadImageToR2({ body, objectKey, contentType });
}

export async function getManufacturingImage(objectKey: string, bucket = manufacturingImageBucket()) {
  const { client } = getR2Config();
  const response = await client.send(new GetObjectCommand({ Bucket: bucket, Key: objectKey }));
  if (!response.Body) throw new Error("Item image has no body");
  return response.Body.transformToByteArray();
}

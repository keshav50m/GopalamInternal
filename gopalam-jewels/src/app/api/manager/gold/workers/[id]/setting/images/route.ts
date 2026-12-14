import { randomUUID } from "node:crypto";
import { ObjectId } from "mongodb";
import { NextRequest, NextResponse } from "next/server";
import { requireAuthenticatedUser } from "@/lib/manager-auth";
import { settingCollections } from "@/lib/manager-setting-store";
import { getManufacturingImage, manufacturingImageBucket, putManufacturingImage } from "@/lib/r2";

type Context = { params: Promise<{ id: string }> };
const key = (worker: string, image: string) => `manufacturing/setting/${worker}/${image}.webp`;
export async function POST(request: NextRequest, { params }: Context) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  const { id } = await params;
  if (!ObjectId.isValid(id)) return NextResponse.json({ error: "Invalid worker." }, { status: 400 });
  if (Number(request.headers.get("content-length")) > 3_000_000) return NextResponse.json({ error: "Image is too large." }, { status: 413 });
  try {
    const { workers, db } = await settingCollections();
    if (!await workers.findOne({ _id: new ObjectId(id), stage: "setting", deletedAt: { $exists: false } }, { projection: { _id: 1 } })) return NextResponse.json({ error: "Worker is unavailable." }, { status: 404 });
    const form = await request.formData();
    const file = form.get("image");
    const itemId = form.get("itemId");
    if (typeof itemId !== "string" || !/^[a-zA-Z0-9-]{1,80}$/.test(itemId)) return NextResponse.json({ error: "Invalid item." }, { status: 400 });
    if (!(file instanceof File) || file.size > 2_000_000 || file.type !== "image/webp") return NextResponse.json({ error: "Choose an image under 2 MB." }, { status: 400 });
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (Buffer.from(bytes.subarray(0, 4)).toString() !== "RIFF" || Buffer.from(bytes.subarray(8, 12)).toString() !== "WEBP") return NextResponse.json({ error: "Invalid image." }, { status: 400 });
    const imageId = randomUUID();
    await putManufacturingImage(bytes, key(id, imageId), "image/webp");
    await db.collection<{ _id: string; workerId: string; itemId: string; objectKey: string; bucket: string; contentType: string; filename: string; uploadedBy: string; uploadedAt: Date; bytes: number }>("managerSettingItemImages").insertOne({ _id: imageId, workerId: id, itemId, objectKey: key(id, imageId), bucket: manufacturingImageBucket(), contentType: file.type, filename: String(form.get("filename") ?? file.name).slice(0, 255), uploadedBy: auth.user._id!.toHexString(), uploadedAt: new Date(), bytes: bytes.length });
    return NextResponse.json({ imageId });
  } catch (error) {
    console.error("Manufacturing item image upload failed", error);
    const accessDenied = error instanceof Error && error.name === "AccessDenied";
    const message = accessDenied ? "R2 denied access to the image bucket. Update the website R2 credentials with read and write access to R2_BUCKET_NAME." : error instanceof Error && error.message.startsWith("Missing required R2 configuration:") ? "Image storage is not configured. Set R2_BUCKET_NAME and the R2 credentials for the website." : "Unable to store image. Please try again.";
    return NextResponse.json({ error: message }, { status: 503 });
  }
}
export async function GET(request: NextRequest, { params }: Context) {
  const auth = await requireAuthenticatedUser();
  if (auth.response || !auth.user) return auth.response!;
  const { id } = await params;
  const imageId = request.nextUrl.searchParams.get("imageId") ?? "";
  if (!ObjectId.isValid(id) || !/^[a-f0-9-]{36}$/.test(imageId)) return new NextResponse(null, { status: 400 });
  try {
    const { db } = await settingCollections();
    const image = await db.collection<{ _id: string; workerId: string; objectKey?: string; bucket?: string }>("managerSettingItemImages").findOne({ _id: imageId, workerId: id });
    if (!image) return new NextResponse(null, { status: 404 });
    const bytes = await getManufacturingImage(image.objectKey ?? key(id, imageId), image.bucket);
    return new NextResponse(Buffer.from(bytes), { headers: { "Content-Type": "image/webp", "Cache-Control": "private, max-age=3600", "X-Content-Type-Options": "nosniff" } });
  } catch { return new NextResponse(null, { status: 404 }); }
}

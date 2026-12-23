import { get } from "@vercel/blob";

// The APK lives in PRIVATE Vercel Blob storage (no public link). This route
// sits behind the login (proxy.ts) and streams the file straight to the
// phone, so the Settings button is a one-tap download.
const APK_PATH = "android/budget-ni-bes.apk";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET() {
  const file = await get(APK_PATH, { access: "private" }).catch(() => null);
  if (!file || file.statusCode !== 200) {
    return new Response("The Android app isn't available right now.", { status: 404 });
  }
  return new Response(file.stream, {
    headers: {
      "Content-Type": "application/vnd.android.package-archive",
      "Content-Length": String(file.blob.size),
      "Content-Disposition": 'attachment; filename="budget-ni-bes.apk"',
      "Cache-Control": "private, no-store",
    },
  });
}

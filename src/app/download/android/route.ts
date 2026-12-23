import { NextResponse } from "next/server";

// The APK is attached to the latest GitHub release of this repo. This route
// sits behind the login (proxy.ts), so the Settings button only works when
// signed in. GitHub's "latest/download" URL always points at the newest build.
const LATEST_APK =
  "https://github.com/IamKen1/budget-ni-bes/releases/latest/download/budget-ni-bes.apk";

export function GET() {
  return NextResponse.redirect(LATEST_APK, 302);
}

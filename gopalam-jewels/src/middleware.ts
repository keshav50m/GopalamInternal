import { NextRequest, NextResponse } from "next/server";
import { AUTH_COOKIE_NAME, verifySessionToken } from "@/lib/auth-shared";

import { AUTH_COOKIE_NAME as MANAGER_COOKIE, verifySessionToken as verifyManagerSession } from "@/lib/manager-auth-shared";

const PUBLIC_PATHS = ["/login", "/forgot-password"];
const PUBLIC_API_PREFIX = "/api/auth/";
const PUBLIC_CATALOGUE_PATH_PREFIX = "/catalogue/";
const PUBLIC_CATALOGUE_API_PREFIX = "/api/catalogue/";

export async function middleware(request: NextRequest) {
  const pathname = request.nextUrl.pathname;
  if (pathname === "/manager" || pathname.startsWith("/manager/") || pathname.startsWith("/api/manager/")) {
    if (["/manager/login", "/manager/forgot-password"].includes(pathname) || pathname.startsWith("/api/manager/auth/")) {
      return NextResponse.next();
    }
    const managerToken = request.cookies.get(MANAGER_COOKIE)?.value;
    const manager = managerToken ? await verifyManagerSession(managerToken) : null;
    if (manager) return NextResponse.next();
    if (pathname.startsWith("/api/")) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    return NextResponse.redirect(new URL("/manager/login", request.url));
  }
  const isPublicPage = PUBLIC_PATHS.includes(pathname);
  const isPublicApi = pathname.startsWith(PUBLIC_API_PREFIX);
  const isPublicCatalogue = pathname.startsWith(PUBLIC_CATALOGUE_PATH_PREFIX);
  const isPublicCatalogueApi = pathname.startsWith(PUBLIC_CATALOGUE_API_PREFIX);
  const token = request.cookies.get(AUTH_COOKIE_NAME)?.value;
  const session = token ? await verifySessionToken(token) : null;

  if (
    pathname === "/" &&
    session &&
    !request.nextUrl.searchParams.has("select") &&
    !request.nextUrl.searchParams.has("changeType")
  ) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  if (isPublicPage || isPublicApi || isPublicCatalogue || isPublicCatalogueApi) {
    return NextResponse.next();
  }

  if (session) return NextResponse.next();

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("returnTo", `${pathname}${request.nextUrl.search}`);
  return NextResponse.redirect(loginUrl);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)"],
};

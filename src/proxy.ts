import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

const PROTECTED_PREFIXES = [
  "/prepare",
  "/onboarding",
  "/seeker",
  "/wali",
  "/scholar",
  "/admin",
  "/closure",
];

function isProtectedPath(pathname: string): boolean {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function getAuthPortalForPath(pathname: string): string {
  if (pathname === "/wali" || pathname.startsWith("/wali/")) return "/auth/wali";
  if (pathname === "/scholar" || pathname.startsWith("/scholar/")) return "/auth/scholar";
  if (pathname === "/admin" || pathname.startsWith("/admin/")) return "/auth/admin";
  return "/auth/seeker";
}

/**
 * Next.js 16 Proxy (replaces middleware.ts).
 * Refreshes @supabase/ssr session cookies via getUser() and redirects
 * unauthenticated visits to protected workspace routes to /auth.
 * Authorization and role checks are still enforced server-side in every
 * API route and page load.
 */
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const publishableKey =
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY?.trim();

  if (!url || !publishableKey) {
    return response;
  }

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        for (const { name, value } of cookiesToSet) {
          request.cookies.set(name, value);
        }
        response = NextResponse.next({ request });
        for (const { name, value, options } of cookiesToSet) {
          response.cookies.set(name, value, options);
        }
      },
    },
  });

  const {
    data: { user },
  } = await supabase.auth.getUser();

  const pathname = request.nextUrl.pathname;
  if (!user && isProtectedPath(pathname)) {
    const loginUrl = new URL(getAuthPortalForPath(pathname), request.url);
    loginUrl.searchParams.set("next", pathname);
    const redirectResponse = NextResponse.redirect(loginUrl);
    for (const cookie of response.cookies.getAll()) {
      redirectResponse.cookies.set(cookie);
    }
    return redirectResponse;
  }

  return response;
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|brand/|logo-motion/|api/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico)$).*)",
  ],
};

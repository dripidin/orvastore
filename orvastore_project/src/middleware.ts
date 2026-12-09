import { type NextRequest, NextResponse } from "next/server";

import { applySecurityHeaders } from "@/lib/security/headers";
import {
  isMarkdownNegotiablePath,
  renderStorefrontMarkdown,
  STOREFRONT_LINK_HEADER,
} from "@/lib/seo/storefront-markdown";

const TIKTOK_SIGNATURE_FILE_PATH_REGEX = /^\/(?:(?:\.well-known|terms|privacy)\/)?tiktok[A-Za-z0-9_.-]{4,100}\.txt$/i;

const APP_OR_API_PREFIX_REGEX = /^\/(?:api|dashboard|auth|checkout)(?:\/|$)/i;

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const trimmedPath = pathname === "/" ? "/" : pathname.replace(/\/+$/, "");
  const isAppOrApiPath = APP_OR_API_PREFIX_REGEX.test(trimmedPath);

  // Preserve SSE stream route without interfering with streaming headers
  if (trimmedPath === "/api/orders/stream") {
    return applySecurityHeaders(NextResponse.next(), request);
  }

  if (
    !isAppOrApiPath &&
    (request.method === "GET" || request.method === "HEAD") &&
    TIKTOK_SIGNATURE_FILE_PATH_REGEX.test(trimmedPath)
  ) {
    const verifyUrl = new URL(
      `/api/integrations/tiktok/domain-verify/?file=${encodeURIComponent(trimmedPath.slice(1))}`,
      request.url,
    );
    return applySecurityHeaders(NextResponse.rewrite(verifyUrl), request);
  }

  if (
    !isAppOrApiPath &&
    (request.method === "GET" || request.method === "HEAD") &&
    isMarkdownNegotiablePath(pathname)
  ) {
    const accept = (request.headers.get("accept") || "").toLowerCase();
    if (accept.includes("text/markdown")) {
      const markdown = renderStorefrontMarkdown(pathname);
      const mdResponse = new NextResponse(request.method === "HEAD" ? null : markdown, {
        status: 200,
        headers: {
          "Content-Type": "text/markdown; charset=utf-8",
          Vary: "Accept",
          Link: STOREFRONT_LINK_HEADER,
          "Content-Signal": "search=yes, ai-input=yes, ai-train=no",
          "Cache-Control": "public, max-age=60",
        },
      });
      return applySecurityHeaders(mdResponse, request);
    }

    const response = NextResponse.next();
    response.headers.set("Link", STOREFRONT_LINK_HEADER);
    response.headers.append("Vary", "Accept");
    response.headers.set("Content-Signal", "search=yes, ai-input=yes, ai-train=no");
    return applySecurityHeaders(response, request);
  }

  return applySecurityHeaders(NextResponse.next(), request);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.png|apple-icon.png|apple-touch-icon.png|images/).*)"],
};

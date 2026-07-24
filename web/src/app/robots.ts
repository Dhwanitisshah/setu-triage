import type { MetadataRoute } from "next";

// /d/ share-link pages carry per-visit access via an unauthenticated token
// in the URL; also headed off per-page with X-Robots-Tag: noindex, nofollow
// (web/src/app/d/[token]/route.ts) since crawlers don't always honor robots.txt.
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: "*",
      disallow: ["/d/"],
    },
  };
}

import { useHead, useSeoMeta } from "@unhead/react";

import { THEME } from "@/config/themes.ts";
import { useSceneStore } from "@/store/use-scene-store.ts";

const DEFAULT_DESCRIPTION = "写给 H.P. 的";

export function SeoHead() {
  const config = useSceneStore((s) => s.config);

  const pageTitle = config.title
    ? `${config.title} · H.P. 要天天开心`
    : config.recipient
      ? `致 ${config.recipient} · 天天开心`
      : "H.P. 要天天开心";

  const pageDescription = config.subtitle
    ? `${config.subtitle} — 写给 H.P. 的`
    : DEFAULT_DESCRIPTION;

  const canonicalHref =
    typeof window !== "undefined"
      ? `${window.location.origin}${window.location.pathname}`
      : undefined;

  const ogImageUrl =
    typeof window !== "undefined" ? `${window.location.origin}/og-image.png` : "/og-image.png";

  useSeoMeta({
    title: pageTitle,
    description: pageDescription,
    robots: "index, follow",
    themeColor: THEME.bgTop,
    ogTitle: pageTitle,
    ogDescription: pageDescription,
    ogType: "website",
    ogSiteName: "H.P. 要天天开心",
    ogLocale: "zh_CN",
    ogUrl: canonicalHref,
    ogImage: ogImageUrl,
    ogImageWidth: 1200,
    ogImageHeight: 630,
    ogImageAlt: "H.P. 要天天开心",
    twitterCard: "summary_large_image",
    twitterTitle: pageTitle,
    twitterDescription: pageDescription,
    twitterImage: ogImageUrl,
    twitterImageAlt: "H.P. 要天天开心",
  });

  useHead({
    htmlAttrs: {
      lang: "zh-CN",
    },
    meta: [
      {
        name: "keywords",
        content: "H.P., H.P. 要天天开心",
      },
    ],
    link: [
      { rel: "icon", type: "image/svg+xml", href: "/favicon.svg" },
      { rel: "apple-touch-icon", sizes: "180x180", href: "/apple-touch-icon.png" },
      { rel: "manifest", href: "/site.webmanifest" },
      ...(canonicalHref ? [{ rel: "canonical" as const, href: canonicalHref }] : []),
    ],
    script: [
      {
        type: "application/ld+json",
        innerHTML: JSON.stringify({
          "@context": "https://schema.org",
          "@type": "WebApplication",
          name: "H.P. 要天天开心",
          description: pageDescription,
          applicationCategory: "EntertainmentApplication",
          operatingSystem: "Any",
          inLanguage: "zh-CN",
          image: ogImageUrl,
        }),
      },
    ],
  });

  return null;
}

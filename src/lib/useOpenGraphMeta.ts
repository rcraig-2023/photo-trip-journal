import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { signedUrl } from "./touri";

function upsertMetaTag(
  attrName: "property" | "name",
  attrValue: string,
  content: string,
) {
  if (typeof document === "undefined" || !content) return;
  let tag = document.head.querySelector<HTMLMetaElement>(
    `meta[${attrName}="${attrValue}"]`,
  );
  if (!tag) {
    tag = document.createElement("meta");
    tag.setAttribute(attrName, attrValue);
    document.head.appendChild(tag);
  }
  tag.setAttribute("content", content);
}

export function useOpenGraphMeta(opts: {
  title: string;
  description: string;
  imageStoragePath?: string | null | undefined;
  url?: string | undefined;
}) {
  const { title, description, imageStoragePath, url } = opts;

  const imageQuery = useQuery({
    queryKey: ["og-image-url", imageStoragePath ?? null],
    enabled: Boolean(imageStoragePath),
    staleTime: 30 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      if (!imageStoragePath) return null;
      return signedUrl(imageStoragePath);
    },
  });

  const resolvedOrigin =
    typeof window !== "undefined" ? window.location.origin : "";
  const fallbackImage = resolvedOrigin ? `${resolvedOrigin}/icon-512.png` : "/icon-512.png";
  const ogImageUrl =
    imageQuery.data && !imageQuery.data.startsWith("blob:")
      ? imageQuery.data
      : fallbackImage;
  const resolvedUrl =
    url ?? (typeof window !== "undefined" ? window.location.href : "");

  useEffect(() => {
    if (typeof document === "undefined") return;
    if (title) {
      document.title = title;
      upsertMetaTag("property", "og:title", title);
      upsertMetaTag("name", "twitter:title", title);
    }
    if (description) {
      upsertMetaTag("name", "description", description);
      upsertMetaTag("property", "og:description", description);
      upsertMetaTag("name", "twitter:description", description);
    }
    upsertMetaTag("property", "og:type", "website");
    upsertMetaTag("name", "twitter:card", "summary_large_image");
    if (ogImageUrl) {
      upsertMetaTag("property", "og:image", ogImageUrl);
      upsertMetaTag("name", "twitter:image", ogImageUrl);
    }
    if (resolvedUrl) {
      upsertMetaTag("property", "og:url", resolvedUrl);
    }
  }, [title, description, ogImageUrl, resolvedUrl]);

  return {
    ogImageUrl,
    previewImagePath: imageStoragePath ?? null,
  };
}

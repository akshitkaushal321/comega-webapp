"use client";

import { useState } from "react";
import { ExternalLink, ImageOff } from "lucide-react";
import type { WebImage } from "@/types/research";

/** Responsive, source-linked cards for the two real web images in an answer. */
export function WebImageGallery({ images }: { images: WebImage[] }) {
  if (!images.length) return null;

  return (
    <div className="mb-4 pt-2.5 border-t border-white/[0.07] animate-fade-in">
      <div className="mb-2.5 flex items-center gap-1.5 text-[11px] font-semibold text-[#D4D4D8]">
        <span className="inline-block h-1.5 w-1.5 rounded-full bg-[#579BFF]" aria-hidden="true" />
        <span>Images from the web</span>
      </div>
      <div className="web-image-grid">
        {images.slice(0, 2).map((image) => (
          <WebImageCard key={image.id} image={image} />
        ))}
      </div>
    </div>
  );
}

function WebImageCard({ image }: { image: WebImage }) {
  const [state, setState] = useState<"loading" | "loaded" | "error">("loading");

  return (
    <figure className="web-image-card">
      <div className="web-image-frame">
        {state === "loading" && (
          <div className="web-image-placeholder" role="status" aria-label="Loading image">
            <span className="web-image-shimmer" />
          </div>
        )}
        {state === "error" ? (
          <div className="web-image-placeholder web-image-fallback">
            <ImageOff className="h-5 w-5 text-[#71717A]" aria-hidden="true" />
            <span>Preview unavailable</span>
          </div>
        ) : (
          <img
            src={image.url}
            alt={image.title}
            loading="lazy"
            referrerPolicy="no-referrer"
            onLoad={() => setState("loaded")}
            onError={() => setState("error")}
            className={`web-image-img${state === "loaded" ? " is-loaded" : ""}`}
          />
        )}
      </div>
      <figcaption className="web-image-caption">
        <span className="web-image-title" title={image.title}>{image.title}</span>
        <span className="web-image-source">{image.source}</span>
        {image.pageUrl && (
          <a
            href={image.pageUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="web-image-link"
            title={image.pageUrl}
          >
            View source <ExternalLink className="h-3 w-3" aria-hidden="true" />
          </a>
        )}
      </figcaption>
    </figure>
  );
}

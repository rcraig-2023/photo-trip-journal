import { Photo } from "@/components/Photo";
import { cn } from "@/lib/utils";

/**
 * Editorial bento-box photo grid.
 *
 * 1 photo  → full-bleed large aspect on mobile, balanced widescreen plate on desktop
 * 2 photos → 50/50 side-by-side
 * 3 photos → hero on top, two squares below (or 3-column bento on desktop)
 * 4+ photos → clean 2×2 grid (or 4-across strip on wide screens)
 *
 * No borders, no cards — just the photographs and a hairline gap.
 */
export function PhotoGrid({
  photos,
  alt,
  className,
}: {
  photos: { id: string; storage_path: string }[];
  alt: string;
  className?: string;
}) {
  const n = photos.length;
  if (n === 0) return null;

  const shown = photos.slice(0, 4);

  if (n === 1) {
    return (
      <div className={cn("grid max-w-2xl grid-cols-1 gap-[2px]", className)}>
        <Photo
          path={shown[0]!.storage_path}
          alt={alt}
          className="aspect-[4/5] w-full md:aspect-[16/10]"
        />
      </div>
    );
  }

  if (n === 2) {
    return (
      <div className={cn("grid max-w-3xl grid-cols-2 gap-[2px] md:gap-1.5", className)}>
        {shown.map((p) => (
          <Photo
            key={p.id}
            path={p.storage_path}
            alt={alt}
            className="aspect-[3/4] w-full md:aspect-[4/3]"
          />
        ))}
      </div>
    );
  }

  if (n === 3) {
    return (
      <div className={cn("grid max-w-3xl grid-cols-2 gap-[2px] md:grid-cols-3 md:gap-1.5", className)}>
        <Photo
          path={shown[0]!.storage_path}
          alt={alt}
          className="col-span-2 aspect-[3/2] w-full md:col-span-1 md:aspect-[4/3]"
        />
        <Photo
          path={shown[1]!.storage_path}
          alt={alt}
          className="aspect-square w-full md:aspect-[4/3]"
        />
        <Photo
          path={shown[2]!.storage_path}
          alt={alt}
          className="aspect-square w-full md:aspect-[4/3]"
        />
      </div>
    );
  }

  // 4+ photos → 2×2 grid on mobile, 4-across on lg screens
  return (
    <div className={cn("grid max-w-4xl grid-cols-2 gap-[2px] md:gap-1.5 lg:grid-cols-4", className)}>
      {shown.map((p) => (
        <Photo key={p.id} path={p.storage_path} alt={alt} className="aspect-square w-full" />
      ))}
    </div>
  );
}

import Image from "next/image";

import type { NewsImage } from "../../../modules/content/server";

/** An article's image, already resized at upload: no image work in the web containers. */
export function NewsPicture({
  image,
  decorative = false,
  priority = false,
  className,
}: Readonly<{
  image: NewsImage;
  /** On a card the title says it all: screen readers skip the image. */
  decorative?: boolean;
  priority?: boolean;
  className?: string;
}>) {
  return (
    <Image
      src={image.url}
      width={image.width}
      height={image.height}
      alt={decorative ? "" : image.alt}
      className={`h-auto w-full ${className ?? ""}`.trim()}
      priority={priority}
      unoptimized
    />
  );
}

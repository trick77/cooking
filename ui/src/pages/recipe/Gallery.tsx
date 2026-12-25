// The recipe's photo gallery: a scroll-snap track with one photo per view and
// dots showing the current one; without a photo, the recipe's plate.

import { useRef, useState } from "react";
import type { ReactElement } from "react";

import { photoURL } from "../../api/photos";
import type { Photo } from "../../api/types";
import { Icon } from "../../components/Icon";
import { placeholderClass } from "../../components/format";

export interface GalleryProps {
  recipeId: number;
  photos: Photo[];
  title: string;
}

export function Gallery({
  recipeId,
  photos,
  title,
}: GalleryProps): ReactElement {
  const track = useRef<HTMLDivElement | null>(null);
  const [index, setIndex] = useState(0);

  const onScroll = (): void => {
    const el = track.current;
    if (el === null || el.clientWidth === 0) return;
    setIndex(Math.round(el.scrollLeft / el.clientWidth));
  };

  return (
    <div className="d-photo">
      <div className="gallery">
        <div className="gal-track" ref={track} onScroll={onScroll}>
          {photos.length === 0 ? (
            <div>
              <div className={placeholderClass(recipeId)}>
                <Icon name="pot" size={58} />
              </div>
            </div>
          ) : (
            photos.map((photo) => (
              <div key={photo.id}>
                <img src={photoURL(photo.id, "large")} alt={title} />
              </div>
            ))
          )}
        </div>
        {photos.length > 1 ? (
          <div className="dots">
            {photos.map((photo, i) => (
              <i key={photo.id} className={i === index ? "on" : undefined} />
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

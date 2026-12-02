'use client';
import { useEffect, useState } from 'react';
import PhotoImage from '@/components/PhotoImage';

const STEP_MS = 1100;

/**
 * The photo area of a part card. It shows the first photo; while a mouse hovers it, the other photos (if any) fade in
 * one after another, and leaving returns to the first. Only the first photo is loaded until the first hover, a part
 * with one photo renders exactly as before, and touch screens (no hover) keep the first photo. The parent must be
 * `relative` with a size, as for PhotoImage.
 */
export default function HoverGallery({ urls, alt, sizes, className = '' }: { urls: string[]; alt: string; sizes: string; className?: string }) {
  const [hovering, setHovering] = useState(false);
  const [active, setActive] = useState(0);
  const [started, setStarted] = useState(false); // the extra photos are only mounted (and downloaded) after a first hover
  const many = urls.length > 1;

  useEffect(() => {
    if (!many || !hovering) return;
    const timer = window.setInterval(() => setActive((i) => (i + 1) % urls.length), STEP_MS);
    return () => window.clearInterval(timer);
  }, [many, hovering, urls.length]);

  if (!many) return <PhotoImage url={urls[0]} alt={alt} sizes={sizes} className={className} />;

  return (
    <div
      className="absolute inset-0"
      onPointerEnter={(e) => {
        if (e.pointerType !== 'mouse') return;
        setStarted(true);
        setActive(1); // the second photo shows right away instead of after a full step
        setHovering(true);
      }}
      onPointerLeave={() => {
        setHovering(false);
        setActive(0);
      }}
    >
      {urls.map((url, i) =>
        i === 0 || started ? (
          <div key={url + i} className={`absolute inset-0 transition-opacity duration-500 ${i === active ? 'opacity-100' : 'opacity-0'}`} aria-hidden={i !== 0}>
            <PhotoImage url={url} alt={i === 0 ? alt : ''} sizes={sizes} className={className} />
          </div>
        ) : null,
      )}
    </div>
  );
}

'use client';
import { useState } from 'react';
import Image from 'next/image';
import { vehicleImage } from '@/lib/vehicle-images';
import { assetUrl } from '@/lib/api';
import { CarIcon } from '@/components/ui/Icons';

/**
 * Renault model photo for a VehicleModel. Uses the local, optimized image mapped by slug
 * (lib/vehicle-images.ts). Models without a licensed Renault photo get a neutral light placeholder, never an unrelated image or a hotlinked URL.
 */
export default function VehicleImage({
  slug,
  imageUrl,
  name,
  className = '',
  sizes,
  imgClassName = '',
  tone = 'light',
}: {
  slug?: string | null;
  /** A photo chosen in the admin area. It takes priority over the bundled photo for the slug. */
  imageUrl?: string | null;
  name: string;
  className?: string;
  sizes: string;
  imgClassName?: string;
  /** Placeholder style for models without a photo: light tile, or dark when text is laid over the image. */
  tone?: 'light' | 'dark';
}) {
  const img = vehicleImage(slug);
  const [broken, setBroken] = useState<string | null>(null);
  const usable = imageUrl && broken !== imageUrl ? imageUrl : null;
  // A photo uploaded to this site goes through next/image (a small WebP for the phone); other sites cannot be optimised.
  const uploaded = !!usable && usable.startsWith("/") && !usable.startsWith("//");
  const custom = usable && !uploaded ? assetUrl(usable) : null;
  return (
    <div className={`relative overflow-hidden bg-brand-ink ${className}`}>
      {uploaded && usable ? (
        <Image src={usable} alt={name} fill sizes={sizes} onError={() => setBroken(imageUrl ?? null)} className={`object-cover ${imgClassName}`} />
      ) : custom ? (
        // Staff-provided photos come from arbitrary hosts, so next/image's remotePatterns cannot know them.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={custom} alt={name} referrerPolicy="no-referrer" onError={() => setBroken(imageUrl ?? null)} className={`absolute inset-0 h-full w-full object-cover ${imgClassName}`} />
      ) : img ? (
        <Image
          src={img.src}
          alt={name}
          fill
          sizes={sizes}
          placeholder="blur"
          blurDataURL={img.blur}
          className={`object-cover ${imgClassName}`}
        />
      ) : (
        <div className={`grid h-full w-full place-items-center ${tone === 'dark' ? 'bg-linear-to-br from-brand-ink-soft to-brand-ink text-brand-bone/25' : 'bg-linear-to-br from-slate-200 to-slate-100 text-brand-ink/30'}`} role="img" aria-label={name}>
          <CarIcon width={48} height={48} strokeWidth={1.2} />
        </div>
      )}
    </div>
  );
}

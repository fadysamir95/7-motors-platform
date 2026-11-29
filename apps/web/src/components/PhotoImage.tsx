import Image from 'next/image';

/**
 * A photo that fills its (relatively positioned) parent. Photos uploaded to this site (`/uploads/...`) go through
 * next/image, so a phone downloads a resized WebP of a few KB instead of the original PNG of 2 MB. Links to other
 * sites cannot be optimised (their hosts are unknown to next/image), so they are shown as they are.
 */
export default function PhotoImage({ url, alt, sizes, className = '', priority = false }: { url: string; alt: string; sizes: string; className?: string; priority?: boolean }) {
  if (url.startsWith('/') && !url.startsWith('//')) {
    return <Image src={url} alt={alt} fill sizes={sizes} priority={priority} className={className} />;
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img src={url} alt={alt} loading={priority ? 'eager' : 'lazy'} referrerPolicy="no-referrer" className={`absolute inset-0 h-full w-full ${className}`} />
  );
}

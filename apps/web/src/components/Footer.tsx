'use client';
import Image from 'next/image';
import Link from 'next/link';
import { useLocale } from '@/components/LocaleProvider';
import { FacebookIcon, InstagramIcon, MailIcon, PhoneIcon, PinIcon, TiktokIcon } from '@/components/ui/Icons';
import { siteConfig, socialLinks } from '@/lib/site-config';
import type { TranslationKey } from '@/lib/i18n';

const LINKS: { href: string; label: TranslationKey }[] = [
  { href: '/', label: 'home' },
  { href: '/vehicles', label: 'spareParts' },
  { href: '/offers', label: 'ofTitle' },
  { href: '/booking', label: 'bookService' },
  { href: '/marketplace', label: 'navMarketplace' },
  { href: '/wholesale', label: 'wholesale' },
  { href: '/track', label: 'trkLink' },
];

const SOCIAL: { key: keyof typeof socialLinks; label: TranslationKey; icon: typeof FacebookIcon }[] = [
  { key: 'facebook', label: 'socialFacebook', icon: FacebookIcon },
  { key: 'instagram', label: 'socialInstagram', icon: InstagramIcon },
  { key: 'tiktok', label: 'socialTiktok', icon: TiktokIcon },
];

export default function Footer() {
  const { t } = useLocale();
  // Contact details are shown only when configured (see lib/site-config.ts); never placeholders.
  const contacts = [
    siteConfig.phone && { icon: PhoneIcon, label: t('footerPhone'), value: siteConfig.phone, href: `tel:${siteConfig.phone.replace(/\s/g, '')}`, ltr: true },
    siteConfig.email && { icon: MailIcon, label: t('footerEmail'), value: siteConfig.email, href: `mailto:${siteConfig.email}`, ltr: true },
    siteConfig.address && { icon: PinIcon, label: t('footerAddress'), value: siteConfig.address, href: undefined, ltr: false },
  ].filter(Boolean) as { icon: typeof PhoneIcon; label: string; value: string; href?: string; ltr: boolean }[];

  const socials = SOCIAL.filter((x) => socialLinks[x.key]);

  return (
    <footer className="bg-brand-ink text-slate-300">
      <div className={`container-xl grid gap-10 py-14 ${contacts.length ? 'md:grid-cols-[1.4fr_1fr_1fr]' : 'md:grid-cols-[1.4fr_1fr]'}`}>
        <div>
          <Image src="/brand/logo-dark-bg.png" alt="SEVEN MOTORS" width={3122} height={676} sizes="190px" className="h-10 w-auto" />
          <p className="mt-3 max-w-sm text-sm leading-relaxed">{t('footerAbout')}</p>
          {socials.length ? (
            <div className="mt-5">
              <p className="mb-2 text-sm font-bold text-brand-bone">{t('footerFollow')}</p>
              <ul className="flex gap-3">
                {socials.map((x) => (
                  <li key={x.key}>
                    <a
                      href={socialLinks[x.key]}
                      target="_blank"
                      rel="noopener noreferrer"
                      aria-label={t(x.label)}
                      title={t(x.label)}
                      className="flex h-10 w-10 items-center justify-center rounded-full border border-white/15 transition hover:border-brand-lime hover:text-brand-lime focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand-lime"
                    >
                      <x.icon />
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <nav aria-label={t('footerLinks')}>
          <h2 className="mb-4 font-bold text-brand-bone">{t('footerLinks')}</h2>
          <ul className="space-y-2.5 text-sm">
            {LINKS.map((l) => (
              <li key={l.href}>
                <Link href={l.href} className="transition hover:text-brand-lime">{t(l.label)}</Link>
              </li>
            ))}
          </ul>
        </nav>

        {contacts.length ? (
          <div>
            <h2 className="mb-4 font-bold text-brand-bone">{t('footerContact')}</h2>
            <ul className="space-y-3 text-sm">
              {contacts.map((c) => (
                <li key={c.label} className="flex items-start gap-3">
                  <c.icon className="mt-0.5 shrink-0 text-brand-lime" width={18} height={18} />
                  {c.href ? (
                    <a href={c.href} dir={c.ltr ? 'ltr' : undefined} className="transition hover:text-brand-lime">{c.value}</a>
                  ) : (
                    <span>{c.value}</span>
                  )}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
      <div className="border-t border-white/10 py-5 text-xs text-slate-400">
        <div className="container-xl flex flex-col items-center justify-between gap-3 sm:flex-row">
          <p>© 7 MOTORS. {t('footerRights')}.</p>
          <ul className="flex items-center gap-4">
            <li><Link href="/terms" className="transition hover:text-brand-lime">{t('footerTerms')}</Link></li>
            <li><Link href="/privacy" className="transition hover:text-brand-lime">{t('footerPrivacy')}</Link></li>
          </ul>
          <p>
            {t('footerDesignedBy')}{' '}
            <a href="https://fady-samir.me/" target="_blank" rel="noopener noreferrer" className="font-semibold text-slate-300 underline-offset-4 transition hover:text-brand-lime hover:underline">Fady Samir</a>
          </p>
        </div>
      </div>
    </footer>
  );
}

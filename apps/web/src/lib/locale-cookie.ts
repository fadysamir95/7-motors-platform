/**
 * The name of the cookie that remembers the visitor's language. It lives in a plain module (not in
 * components/LocaleProvider.tsx, which is a client file): a server component that imports a constant from a client
 * file gets a reference object instead of the value, so cookies().get(...) would never find the cookie.
 */
export const LOCALE_COOKIE = 'locale';

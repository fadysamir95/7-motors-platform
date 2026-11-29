# CLAUDE.md — 7 MOTORS Platform

Read this file fully before doing any work in this repository. It describes what is **actually implemented**, what is **known broken**, and what is only **recommended**. The three are kept separate on purpose.

## Rules for every Claude session
1. Read this file before starting work.
2. Read the modules you will touch (controller, service, DTOs, module, Prisma models, tests) before editing.
3. Search for an existing implementation or helper before writing a new one.
4. Follow the existing architecture. Any architectural change needs explicit user approval first.
5. No unrelated refactoring, renames or "cleanup" in the same change.
6. Write or update tests for every behavioral change (see Testing).
7. Run the validation commands that apply (see Commands) before reporting done.
8. Finish every task with: modified files, test results (real output, including failures), remaining risks.
9. Ask for approval before anything destructive or high-risk: deleting or overwriting data, migrations, dependency changes, `.env` edits, force-pushes, resetting the DB.
10. Work one issue at a time and stop for review when the user asks for gated work.
11. Never print or commit secrets. Treat `.env` and `.env.local` as private; do not read them out loud or edit them without approval.

## 1. Project overview
7 MOTORS is a Renault-focused automotive platform for the Egyptian market (Arabic-first, RTL). Business domains:
1. Spare-parts e-commerce (catalog, cart, checkout, orders).
2. Service/maintenance booking (hourly slots).
3. Vehicle and part-compatibility management.
4. Inventory and order management.
5. Wholesale (B2B) requests and quotations.
6. Car marketplace (user listings with moderation).
7. Admin dashboard with role-based access.

### Stack (from package.json files)
| Area | Technology |
|---|---|
| Monorepo | npm workspaces (`apps/*`, `packages/*`); `packages/` is empty |
| API | NestJS 11, Prisma 6.19, PostgreSQL 16, Passport-JWT, class-validator, Swagger (`/api/docs`), helmet, compression |
| Web | Next.js 16.4 (App Router), React 19.3, Tailwind CSS 4.3, TypeScript strict |
| Infra | Docker Compose: `postgres:16-alpine` (host port **5435**), `redis:7-alpine` (6379) |
| Tests | Jest 30 + ts-jest, supertest |
| Runtime | Node 22, npm 10 |

`apps/web/AGENTS.md` warns that this Next.js version has breaking changes. Read `node_modules/next/dist/docs/` before writing Next-specific code.

### Layout
```
apps/api/   NestJS API (src/<module>/, prisma/schema.prisma, prisma/seed.ts, prisma/migrations, test/)
apps/web/   Next.js app (src/app routes, src/components/{ui,home}, src/lib/{api.ts,i18n.ts})
infra/      docker-compose.yml
packages/   empty
```

## 2. Architecture (as implemented)

### Backend: modular monolith (no microservices)
Modules in `apps/api/src/`: `auth`, `customers`, `vehicles`, `catalog`, `inventory`, `cart`, `orders`, `bookings`, `marketplace`, `wholesale`, `dashboard`, `audit`, `settings`, `notifications`, `prisma`, `config`. Each follows `<name>.module.ts` / `.controller.ts` / `.service.ts` / `dto/`. `PrismaModule` exports `PrismaService`. `AppModule` loads `ConfigModule` globally with env validation.

- **Auth:** email+password, bcrypt, JWT (7-day, no refresh or revocation). `JwtStrategy.validate` re-reads the user and roles from the DB on every request. Guards: `JwtAuthGuard` (required), `OptionalJwtAuthGuard` (anonymous allowed, **swallows all errors including expired tokens**), `RolesGuard` + `@Roles(...)`. Guards are **opt-in per route, not global**: a new controller route is public unless it declares guards.
- **Roles (enum `RoleName`):** SUPER_ADMIN, ADMIN, SERVICE_MANAGER, INVENTORY_MANAGER, ORDER_MANAGER, MARKETPLACE_MODERATOR, WHOLESALE_MANAGER. Role lists are hardcoded per route. The `Permission`/`RolePermission` tables exist but are **unused**.
- **Config:** `src/config/env.validation.ts` refuses to boot unless `JWT_SECRET` is set, at least 32 chars and not a placeholder. Required env: `DATABASE_URL`, `JWT_SECRET`; also `PORT`, `FRONTEND_URL`, `REDIS_URL`. Optional: `UPLOAD_DIR` (where uploaded vehicle photos are stored; default `apps/api/uploads`, git-ignored), `TRUST_PROXY`, `RATE_LIMIT=off` (tests only). See `apps/api/.env.example`.
- **Bootstrap (`main.ts`):** helmet, compression, CORS limited to `FRONTEND_URL`, global `ValidationPipe({ whitelist, forbidNonWhitelisted, transform })`, Swagger.
- **Redis, BullMQ, ioredis** are installed/running but **not used by any code**. `@nestjs/throttler` is used (in-memory counters).

### Data model (Prisma, ~40 models, one migration `init`)
Users/Roles/Permissions · `CustomerProfile` · `VehicleModel → VehicleGeneration → VehicleVariant (EngineType)` · `ProductCategory` (tree) · `Product` + `ProductTranslation` (ar/en) + `ProductImage` + `ProductVehicleCompatibility` (per model, with `ProductCompatibilityYear` per year/variant) · `Inventory` (stock, reserved) + `InventoryMovement` · `Cart/CartItem` (userId or sessionId) · `Order/OrderItem/Payment/PaymentTransaction/Shipment/OrderStatusHistory` · `ServiceType(+translations)/BusinessHour/BookingSlot/BlockedSlot/ServiceBooking/BookingService/BookingStatusHistory` · `CarListing/CarListingImage/CarListingStatusHistory` · `WholesaleRequest/Item/Quotation/Note` · `Notification/NotificationPreference` · `AuditLog` · `SystemSetting`. Money is `Decimal(12,2)`. Localized text lives in `*Translation` tables with `Locale` enum (`ar`, `en`).

### Frontend
Next.js App Router, flat routes: `/`, `/vehicles(/[id])`, `/parts/[id]`, `/track`, `/cart`, `/checkout`, `/orders/success/[id]`, `/booking`, `/marketplace(/[id], /new)`, `/wholesale`, `/login`, `/admin/*` (products, orders, bookings, listings, wholesale, vehicles, notifications). Almost every page is `'use client'` and fetches via `src/lib/api.ts` (`apiGet/apiPost/apiPatch/apiDelete`, base `NEXT_PUBLIC_API_URL`, token from `localStorage('token')` sent as Bearer). State is local `useState` plus `LocaleProvider`. There is no admin layout or client-side route guard.

### Localization / RTL
`src/lib/i18n.ts` holds the ar/en dictionary; `LocaleProvider` exposes `useLocale()` → `{ locale, t, dir, setLocale }`, persists to `localStorage('locale')`, and sets `document.documentElement.lang/dir`. Default is Arabic/RTL (`<html lang="ar" dir="rtl">`). Backend returns translation arrays; the UI picks by locale with fallback.

### Guest identity
Guests are identified by a secret the **server** issues (`POST /cart/session`, 256 random bits), kept in `localStorage('sessionId')` and sent only in the `x-session-id` header on `/cart*` and `/orders/checkout` calls. The API refuses an unknown or malformed id (it never creates a cart from one); `?sessionId=` and a `sessionId` body field are not read. Signed-in users' carts are keyed by account and ignore the header. The secret lives in `localStorage` like the JWT (an XSS would expose both).

## 3. Status: implemented vs. known issues vs. recommendations

### Fixed on `main` (verify with `git log`)
- **P0-8 done:** no JWT fallback secret; boot-time validation; seed admin password comes from env or is generated; login form no longer prefilled.
- **P0-3 done:** `GET /bookings/slots` exists, validated (`YYYY-MM-DD`), UTC-based; covered by e2e tests.
- **P0-1 done:** register creates a `CustomerProfile`; `CustomersService.ensureProfile(userId)` backfills legacy users (idempotent, race-safe); `/orders/me/list` uses `OrdersService.listMine` and ignores client filters; the admin `customerId` filter matches nothing for an unknown id instead of falling through to all orders. Covered by `apps/api/test/customers-orders.e2e-spec.ts` (16 tests, mutation-checked against the three original bugs).
- **P0-4 done (checkout path):** `OrdersService.reserveStock` reserves with one conditional `UPDATE ... WHERE stock - reserved >= qty` (affected-row check), in a stable product order (no deadlocks), and rejects non-positive quantities. Covered by `apps/api/test/checkout-stock.e2e-spec.ts` (6 tests, mutation-checked). Still read-then-write and unused: `InventoryService.reserve/release/consume`. Stock consumption on PAID is P0-5.
- **P0-5 done:** `orders/order-state.ts` holds the transition map (CANCELLED/REFUNDED are final); `OrdersService.transition` is the only place an order's status changes: one transaction, a conditional claim of the order (a repeat or concurrent request gets 409), atomic stock SQL with an `InventoryMovement`. PAID consumes stock once; cancel before payment releases the reservation; cancel/refund after payment but before shipping restocks; after shipping no restock. `PATCH /orders/:id/status` and `POST /orders/:id/payment` use DTOs. Covered by `test/order-lifecycle.e2e-spec.ts` (12, mutation-checked) and `order-state.spec.ts`.
- **P0-6 done:** cart bodies use DTOs (quantity integer 1-99, a merged line is held at 99, adds merge atomically, only published and active parts); guest carts use the server-issued secret above. Checkout never queries a cart with an undefined filter (`orders.checkout.spec.ts`). Covered by `test/cart.e2e-spec.ts`.
- **P0-7 done:** `GET /orders/:id/confirmation` returns a safe summary (no payments, notes, phone, profile) to the owning account, staff, or a guest with the order's `x-order-token` (stateless HMAC of the order id; no schema change); anyone else gets 404. Checkout returns `confirmationToken`, carried to the success page in the URL `#t=` fragment. Covered by `test/order-confirmation.e2e-spec.ts`.
- **Admin dashboard redesign done:** shared kit in `components/admin/kit.tsx`, role-aware nav, list endpoints capped via `common/paging.ts`, `ordersByStatus` on the overview.
- **Vehicle models:** PATCH takes any subset of fields; delete is ADMIN only and answers 409 while parts, bookings or listings use the model; staff upload a photo with `POST /vehicles/:id/image` (multipart field `file`; PNG/JPEG/WebP decided from the bytes, 3 MB cap) and clear it with `DELETE`. Files are stored on local disk (`UPLOAD_DIR`) under generated names and served publicly by `UploadsController` (`/uploads/vehicles/:file`, nosniff, cross-origin allowed). The storefront shows an uploaded photo before the bundled one. **Local disk is not durable on hosts that wipe it on deploy** (needs real storage before production). Covered by `test/vehicle-images.e2e-spec.ts`.
- **Part pages and sharing:** `/parts/[id]` is a server-rendered page (data fetched server-side by `lib/server-api.ts`, inside Suspense as Cache Components requires) with `generateMetadata` (title, description, Open Graph/Twitter preview, canonical), schema.org `Product` JSON-LD (`<` escaped), and the same details body as the pop-up (`components/PartDetails.tsx`, shared with `PartDetailsDialog`) plus a WhatsApp share link. A missing or unpublished part gets the not-found page with `noindex` (the HTTP status is 200 because the shell has already streamed). `lib/site-url.ts` holds the public address: set `NEXT_PUBLIC_SITE_URL` to the real domain before going live (it feeds share links, canonical/preview addresses, `sitemap.xml` and `robots.txt`; `dev:lan` sets it to the phone address). `sitemap.xml` lists the public pages and every part on sale (up to 5,000). `apps/web` has no test runner, so this was checked against the running site (HTML, metadata, sitemap, pop-up) rather than by an automated test.
- **Part search:** `catalog/product-search.ts` serves both the public and the admin list. Words match in any order (every word must be in the name, SKU, part code or OEM number), part numbers match however they are written (separators ignored, so `7700 274 177` = `7700-274-177` = `7700274177`), Arabic spelling variants and diacritics are folded, and results are ranked (exact part number, number containing the text, name containing the phrase, rest) unless the shopper picks a `sortBy`. It is a raw SQL query returning at most 500 ranked ids that the normal Prisma filters then narrow; the normalisation lives in SQL (`translate`/`regexp_replace`) and must stay identical to `normalizeText`. Not a full-text index: at tens of thousands of products add a trigram index (migration, needs approval). Covered by `test/product-search.e2e-spec.ts` and `product-search.spec.ts`.
- **Order tracking:** `POST /orders/track` (public, 10 tries per 10 minutes per address) takes an order number and the phone used when ordering (compared by its last ten digits, `orders/phone.ts`, against `guestPhone` or the profile phone). Wrong number, wrong phone and unknown order all answer the same 404. It returns the status, items and the dates of each status change, with no notes, staff names, payments or contact details. Web page `/track` (noindex), linked from the success page and the footer. Order numbers are time-based and guessable: never make the order number alone enough to read an order. Covered by `test/order-tracking.e2e-spec.ts` and `phone.spec.ts`.
- **Booking order link:** `POST /bookings` links a booking to an `orderId` only for that order's owner (signed in) or the holder of its `x-order-token`; otherwise the booking is created unlinked, with no error. Ids in the body (`orderId`, `modelId`, `variantId`, `serviceTypeIds`) must be UUIDs, and an id that does not exist answers 400 instead of 500. The success page passes the token to the booking page in the `#t=` fragment. Covered by `test/booking-order-link.e2e-spec.ts`.
- **Related parts:** `GET /products/related?ids=<id[,id...]>&limit=` (public, up to 10 ids, limit 1-8 default 4, `Cache-Control: public, max-age=60`; declared before `products/:id`) returns card-shaped parts (`catalog/related.ts`): first parts bought in the same PAID order as any given part, most often first; then, if short, parts from other categories that fit the same vehicles, best sellers first. Only active, published parts with available stock (`stock - reserved > 0`) are returned, never the given ones. Web `RelatedParts` ("Parts you may also need") is on `/parts/[id]` and the cart (ids = everything in the cart); it renders nothing when empty or on error. Covered by `test/related-parts.e2e-spec.ts`. Tie order between equally co-bought parts is not defined.
- **Light photos on phones:** part photos and uploaded vehicle photos go through `components/PhotoImage.tsx` (and the upload branch of `VehicleImage`), i.e. `next/image` (`fill` + `sizes`): a path starting with `/uploads/` is resized and served as WebP by `/_next/image` (which fetches the original through the `/uploads/*` rewrite to the API), so a phone downloads tens of KB instead of the 2 MB PNG. Measured in headless Chrome at 400 px with the cache off: vehicle page with 12 parts 24.4 MB to 0.49 MB, part page 9.1 MB to 0.20 MB. Links to other sites cannot be optimised (their hosts are unknown to `next/image`), so they stay a plain `<img>`; the photo parent must be `relative` with a size. Needs `sharp` on the host (present in `node_modules`). No automated test: `apps/web` has no runner, checked in the browser (no broken images, no horizontal overflow, phone and desktop). Not done: the admin listing and home-page car photos (arbitrary seller hosts) and the product editor preview still use `<img>`.
- **Wholesale request page:** `/wholesale` is a three-section form (business details, parts, notes) with labels, inline validation that mirrors the API DTO (phone regex, email, 1-100000 quantity, each line needs a name or a part code; focus goes to the first wrong field), a business-type list (the label the shopper saw is stored in `businessType`), an optional vehicle per line (`GET /vehicles?active=true`; the select is hidden if that call fails), add/remove lines (max 50, the new line gets focus), "same as mobile" for WhatsApp, a 429 message, and a success panel with the short reference (first 8 characters of the request id) instead of `alert()`. Web only: the API is unchanged. No automated test (no web runner); checked in headless Chrome on desktop and a 400 px phone (validation, add/remove, real submit against a throw-away API on `motors_test`, no overflow), test rows deleted afterwards.
- **Sales reports:** `GET /dashboard/reports?from&to` (SUPER_ADMIN/ADMIN/ORDER_MANAGER; dates `YYYY-MM-DD`, default the last 30 days, at most 366 days) and the staff page `/admin/reports` (7/30/90 days or a custom period, comparison with the period of the same length right before, daily revenue bars drawn in SVG, best sellers, parts in stock that did not sell, CSV export built in the browser with a BOM and formula-looking cells neutralised). A "sale" is an order with `paymentStatus = PAID` counted on the day it was placed in **Cairo time** (`Africa/Cairo`, so an order at 00:30 Cairo belongs to that day); cancelled and refunded orders drop out because their payment status changes. Raw SQL in `dashboard/reports.service.ts`, exact `Decimal` sums. Profit is not reported: the purchase price of a part is not stored (a column would need a migration). Covered by `test/reports.e2e-spec.ts`.
- **Header on phones:** the site header must fit a 400 px screen for staff too (logo, admin badge, cart, language, menu): the bell and sign-out button are in the mobile menu below `sm`/`md`. A page that is wider than the screen on a phone (the header was 465 px once) makes the browser shift and shrink the page; check `document.documentElement.scrollWidth <= clientWidth` when adding header items.
- **Order sheet (print):** staff open `/admin/orders/[id]/print` from the order details pop-up ("Print order sheet"): a sheet for whoever prepares or delivers the order (parts with a box to tick each, SKU, quantity, the price actually charged, customer, phone, address, the customer's own note, totals, signature lines). It shows the Arabic part names, never the staff's internal status notes. It reads `GET /orders/:id` (ORDER_MANAGER/ADMIN/SUPER_ADMIN; other staff roles see a "no access" message). The print rules at the end of `globals.css` hide every `<header>`, `<footer>`, the staff menu and `.no-print`: so never use a `<header>` element inside printable content, and give anything that must not print the `no-print` class. Contact details in the sheet come from `siteConfig` (empty unless configured).
- **Dev server caveat:** Turbopack can keep serving an old compiled stylesheet after edits to `globals.css`, even after restarting `dev:lan` (its cache keys on file content, and `touch` does not change it). If new CSS does not show up, change the file's content (add and remove a throw-away rule) and reload.
- **Sale prices:** `Product.salePrice` is entered in the part editor (empty removes it) and validated by `assertValidSale` (above zero and below the price; checked against the price that will be in force when only one of them changes; CSV import has a `salePrice` column, blank leaves it alone). `effectivePrice` (`catalog/pricing.ts`) is what checkout charges, in `Prisma.Decimal` (a stored sale price that is not valid is ignored); `OrderItem.unitPrice` keeps the price of that moment. The web mirrors the rule in `lib/pricing.ts` (`unitPrice`, `discountPercent`) and shows the old price struck through with a percent-off badge (`PriceTag`). The server is the one that charges: never trust a price from the browser. Not done: the public price filter and `sortBy=price` still use the normal price, and there are no start/end dates for a sale (needs a migration). Covered by `test/sale-price.e2e-spec.ts`.
- **Part names:** the Arabic name is required (API: create and any `translations` update must include a non-blank `ar`; CSV new SKUs need `nameAr`), the English name is optional. The store shows the Arabic name in both languages (`lib/part-name.ts` `partName`, falling back to any name, then the SKU); the English name, if there is one, appears on request through `EnglishName` (an `EN` chip on cards, a labelled button in the pop-up and page). Descriptions still follow the page language.
- **Language cookie:** `LOCALE_COOKIE` lives in `lib/locale-cookie.ts`, NOT in `components/LocaleProvider.tsx`. That file is a client component: a server component importing a constant from it gets a reference object instead of the value, `cookies().get()` finds nothing and every full page load rendered Arabic (the chosen language was forgotten on reload). Import shared constants into server code only from plain modules.
- **Part photos:** `POST /admin/products/images` (INVENTORY_MANAGER/ADMIN, multipart field `file`, PNG/JPEG/WebP decided from the bytes, 3 MB) stores a photo under `UPLOAD_DIR/parts` and returns `{ url: '/uploads/parts/<uuid>.<ext>' }`; the editor then saves that address in the part's `images` like any link (links to other sites still work). Taking a photo off a part deletes its file if no other part uses it (`catalog/part-images.ts`); deleting a part keeps its files because the audit snapshot is meant to allow restoring it. A photo uploaded and then abandoned in the editor is left on disk (no cleanup job yet). Photos are served by `UploadsController` (`/uploads/vehicles|parts/:file`), and `apps/web/next.config.ts` rewrites `/uploads/*` to the API (`API_INTERNAL_URL`, else `NEXT_PUBLIC_API_URL`) so the same address works on the site's own domain (part pages, previews). Same durability caveat as vehicle photos: local disk. Covered by `test/part-images.e2e-spec.ts`.
- **Opening hours:** `GET /bookings/business-hours` (public) and `PUT /bookings/business-hours/:day` (SERVICE_MANAGER/ADMIN) edit `BusinessHour`; the slot list and `POST /bookings` both obey them (closed day or hours outside the range: 400). A weekday with no saved row is open 08:00-18:00. Admin UI: "Working hours" on the bookings page. Covered by `test/business-hours.e2e-spec.ts`.

- **P0-2 done:** `userId = null` notifications are staff broadcasts: only staff see them; everyone else sees only their own; `markRead` is ownership-checked (`notifications.service.ts`). Covered by `test/security.e2e-spec.ts`.
- **Staff-area hardening done:**
  - Every route is rate limited (global `ThrottlerGuard`, 300/min per address, in memory); stricter on login (10/min), register (10/h), checkout, bookings, marketplace listings, wholesale and parts requests. `RATE_LIMIT=off` disables it (tests only).
  - `RolesGuard` fails closed (no `@Roles` means nobody) and records refusals in `AuditLog`. `AuditInterceptor` records every staff write (field names only, never values). Failed sign-ins are logged with a hashed e-mail. Product deletion keeps a full snapshot in the audit log.
  - Deleting a part is ADMIN/SUPER_ADMIN only; the public product endpoints hide inactive/unpublished parts (staff use `GET /admin/products(/:id)`); the public list has a validated, capped query.
  - Sessions: JWT pinned to HS256; staff tokens last 12 h, customers 7 d; roles always come from the database; sign-in compares against a dummy hash for unknown e-mails (no timing leak); register needs 10-72 characters.
  - Public wholesale form and staff wholesale/audit bodies now use DTOs; image links must be `http(s)://` or a single-slash path; JSON bodies are capped at 1 MB; `TRUST_PROXY` sets the real-client-address handling behind a proxy.
  - Web: security headers (frame denial, nosniff, referrer, permissions, HSTS, a partial CSP) on every page; `/admin` is `no-store`, `noindex` and disallowed in robots.
  - `test/security.e2e-spec.ts` asserts the list of non-staff routes, so a new open route fails the suite until it is added on purpose.
  - Reset a forgotten staff password with `npx ts-node prisma/reset-admin-password.ts` (run it yourself).

### Known open issues (from the audit; do not assume they are fixed)
- No screen for `BlockedSlot` (blocking a single date or hour); it is only in the database.
- Security still open: JWT in `localStorage` (an XSS would expose it; an httpOnly cookie needs an approved change), no token revocation or account lockout (needs a schema change), no two-factor sign-in, no full CSP with `script-src` (needs nonces), rate-limit counters are per API instance (use Redis for several instances), other staff bodies (`bookings` status/block-slot, `marketplace`) still lack DTOs.
- P1/P2: no global auth guard; many `any` bodies/queries without DTOs; no pagination caps; no DB indexes on FK/filter columns; JWT in `localStorage`; `@prisma/client` is in API `devDependencies`; money math uses `Number`; order/booking refs use `Date.now()+random`; `salePrice`/tax/shipping not applied at checkout; no payment integration (CARD is a label only); admin pages have no client guard; web has 51 `no-explicit-any` lint errors; `sitemap.ts` hardcodes localhost.

### Recommendations only (NOT implemented)
Global guard + `@Public()`, `common/` module, `packages/shared`, `(storefront)`/`(admin)` route groups, server-component data fetching, locale routing (`next-intl`), cookie-based auth, permission matrix, BullMQ notifications, full-text/OEM search, payment gateway, durable image storage (S3 or similar) and resizing.

## 4. Development guidelines

**TypeScript.** Web is `strict`. API is not strict (`noImplicitAny: false`); still write explicit types, and do not add new `any`. Prefer enums from `@prisma/client` over string literals; no `as any` casts to dodge types.

**NestJS.** One module per domain; keep controllers thin (parse/guard/delegate) and put logic in services. Declare guards explicitly on every route that is not meant to be public. Use `@CurrentUser()` for the authenticated user. Throw Nest HTTP exceptions (`NotFoundException`, `ConflictException`, `BadRequestException`, `ForbiddenException`). Reuse existing helpers (e.g. `CustomersService.ensureProfile`) rather than re-querying profiles.

**DTOs / validation.** Every request body and query uses a class-validator DTO (`@IsUUID`, `@IsInt @Min @Max`, `@IsEnum`, `@Matches`, etc.). The global pipe forbids unknown fields. Never accept `any` or inline-typed bodies for new endpoints. Cap pagination (`limit`) and validate enums.

**Prisma.** Schema changes go through `prisma migrate` with a committed migration; never `db push` against shared data. Use `$transaction` for multi-write operations. Use `select`/`include` deliberately. Atomic counters via SQL/`increment`, never read-modify-write. Use `Decimal` for money. Handle `P2002` (unique) explicitly.

**Next.js / React.** Check `node_modules/next/dist/docs/` first. Use `@/` imports, existing `components/ui/*` (`Button`, `Card`, `Feedback`) and the `api` helpers. Keep new pages consistent with existing ones; prefer server components for new public read-only pages when practical. Use `next/image` for new images.

**Error handling.** API: surface meaningful HTTP codes (400 validation, 401/403 auth, 404, 409 conflict); never leak stack traces or internal data. Web: show errors via `Feedback`/inline messages, not silent `.catch(() => {})` in new code.

**Security.** Enforce ownership on every customer-scoped resource (check the resource belongs to the caller). Never return password hashes, tokens, provider refs, other users' data or internal notes. Validate all input. No secrets in code, tests, docs or logs. Do not widen CORS. Keep helmet.

**Performance.** Avoid unbounded lists and deep includes on list endpoints; add indexes with migrations when adding new filter columns; don't introduce N+1 loops.

**Testing.**
- Unit tests: `*.spec.ts` beside the code, Prisma mocked.
- Integration/e2e: `apps/api/test/*.e2e-spec.ts`, real Postgres. Use `createTestApp()` (`test/create-test-app.ts`, applies the same global pipe as `main.ts`). `test/setup-env.ts` forces the `motors_test` database and refuses any database name not ending in `_test`, and generates a random `JWT_SECRET`. Clean up the rows your test creates.
- Every security, inventory, order or booking fix needs a regression test (including concurrency tests where races are involved).
- Report real results; never claim tests passed without running them.

## 5. Business rules (as implemented unless marked)

- **Vehicles and compatibility.** Models (Logan, Sandero, Megane 2/3/4, Duster, Fluence, Captur, Kadjar, Clio, Scenic, Lodgy, Symbol, Koleos) are seeded. Compatibility is per product+model, optionally narrowed by year and variant. Public `GET /vehicles` lists active models; writes need ADMIN/INVENTORY roles.
- **Catalog.** Products have unique `sku`, optional `partCode`/`oemReference`, ar/en translations, category tree, `isActive`/`isPublished`. Public read; writes require SUPER_ADMIN/ADMIN/INVENTORY_MANAGER.
- **Inventory.** `Inventory.stock` is on-hand, `reserved` is held for pending orders; available = `stock - reserved`. Every change should leave an `InventoryMovement` (checkout reservation does not write one yet; consume/release/restock do). Stock must never go negative and `reserved` must never exceed `stock`. Checkout reservation and the status transitions are atomic.
- **Cart.** One cart per user or per guest session; `(cartId, productId)` unique; quantity is an integer 1-99 (enforced by DTO and service).
- **Orders and checkout.** Checkout builds an order from the cart, reserves stock, creates a `Payment` (idempotency via `idempotencyKey`) and `OrderStatusHistory`, then clears the cart. Payment methods: CASH, CARD (no gateway). Fulfillment: DELIVERY, PICKUP. Statuses: PENDING_PAYMENT → PAID → PROCESSING → READY_FOR_PICKUP/SHIPPED → DELIVERED, plus CANCELLED/REFUNDED (transitions are enforced by `order-state.ts`). Stock is consumed when an order becomes PAID. A user's orders must only be visible to that user; staff (SUPER_ADMIN/ADMIN/ORDER_MANAGER) see all.
- **Service bookings.** Hourly slots 08:00–17:00 (fixed list in `bookings.service.ts`) trimmed by the weekday's `BusinessHour` (closed day = no slots, seed: Sunday closed; editable in the admin UI); `BlockedSlot` blocks a time. A slot can hold one active booking (transaction + unique `slotId`; concurrent duplicates return 409). Cancel/reject frees the slot. Public creation allowed (guest or user); management is SERVICE_MANAGER/ADMIN.
- **Marketplace.** A listing requires exactly 5 image URLs and starts `PENDING_REVIEW`; moderators move it through APPROVED/REJECTED/PUBLISHED/SOLD/EXPIRED with status history. Only `PUBLISHED` listings are public.
- **Wholesale.** Public request submission (currently unvalidated; open to spam); staff (WHOLESALE_MANAGER/ADMIN) manage status, notes and quotations.
- **Dashboard.** `GET /dashboard/overview` aggregates counts and paid revenue for any staff role.
- **Notifications and audit.** `NotificationsService.notifyStaff` broadcasts (no user) after the real work has committed and never throws (a failed alert is logged, not surfaced). Produced for: new booking, new order (`orderNumber` and total only), wholesale and parts requests, car listings submitted, and low stock (once, when a PAID order takes stock down to `lowStockThreshold`). Bodies must not contain contact details. A broadcast has one shared `isRead` flag, so one staff member marking it read clears it for everyone (per-user read state needs a schema change). The web header shows a bell with the unread count (polled every minute, staff only). `test/staff-alerts.e2e-spec.ts` covers it. Email/WhatsApp delivery is not implemented. `userId = null` is a staff broadcast (enforced, P0-2). `AuditLog` is written by `AuditInterceptor` (staff writes) and `RolesGuard` (refusals) and is readable by ADMIN.

## 6. UI/UX guidelines
- Use brand tokens from `apps/web/src/app/globals.css` (`brand-navy`, `brand-charcoal`, `brand-silver`, `brand-orange`, `brand-blue`, `card`, `border`, `muted`) via Tailwind theme names; do not introduce ad-hoc hex colors.
- Reuse and extend `components/ui/*`; do not duplicate buttons/cards. Prefer `.container-xl` for page width.
- Mobile-first: design for small screens, then scale up with Tailwind breakpoints.
- Every user-facing string goes through `t()` with both `ar` and `en` entries; never hardcode one language.
- Use logical properties (`ms-*`, `me-*`, `ps-*`, `text-start`) rather than `left/right` so RTL and LTR both work. Test both directions.
- Accessibility: meaningful `alt` text, labels on inputs, keyboard-operable controls, sufficient contrast, visible focus.
- Existing pages hold placeholder text/English labels in places (e.g. admin dashboard); do not copy that pattern into new code.

## 7. Commands
Run from the repo root unless noted. Windows host with Git Bash/PowerShell; paths contain spaces, so quote them.

| Purpose | Command | Status |
|---|---|---|
| Install | `npm install` (root) | works (workspace) |
| Start DB/Redis | `npm run db:up` / `npm run db:down` | root scripts wrap `docker compose -f infra/docker-compose.yml` |
| API dev | `npm run dev:api` (needs a valid `JWT_SECRET` in `apps/api/.env`) | works once configured |
| Web dev | `npm run dev:web` | works |
| Phone / LAN dev | `npm run dev:lan` | `scripts/dev-lan.mjs`: starts API and website with this computer's Wi-Fi address and prints the link for a phone on the same network (open that same link on the PC too, not `localhost`: CORS allows one origin). Never edits `.env`; uses a temporary `JWT_SECRET` if `apps/api/.env` has no valid one. The Wi-Fi must be a Private network in Windows with Node.js allowed through the firewall. Dev only; the browser has no `crypto.randomUUID` on plain http, use `lib/uuid.ts` `newId()` |
| API type-check | `cd apps/api && npx tsc --noEmit` | verified, clean |
| Web type-check | `cd apps/web && npx tsc --noEmit` | verified, clean |
| API unit tests | `cd apps/api && npx jest` | verified |
| API e2e tests | `cd apps/api && npx jest --config test/jest-e2e.json --runInBand` (uses `motors_test`) | verified |
| Web lint | `cd apps/web && npx eslint` | runs; currently reports 52 errors (mostly `no-explicit-any`) |
| Prisma validate | `cd apps/api && npx prisma validate` | verified |
| Prisma generate | `cd apps/api && npx prisma generate` | standard; not re-run in audit |
| Migrate (dev DB) | `cd apps/api && npx prisma migrate deploy` / `migrate dev` | only with user approval |
| Test DB migrate | `DATABASE_URL="postgresql://…/motors_test?schema=public" npx prisma migrate deploy` | used once to create `motors_test` |
| Seed | `cd apps/api && npx ts-node prisma/seed.ts` | needs `SEED_ADMIN_PASSWORD` or prints a generated one |

**Commands that need correction (do not rely on them as-is):**
- `npm run lint` (root/api): the API script uses `--fix` (rewrites files) and type-checked ESLint **crashes with out-of-memory**. Run ESLint on specific files without `--fix`.
- `npm test` (root): fails because `apps/web` has no `test` script.
- `npm run build`: not verified in the audit (writes `dist/` and `.next/`).
- `contract:emit` in `apps/api/package.json` (`prisma contract emit`) looks invalid for Prisma 6.
- The README previously said to `npm install` per app; use the root install.

Local Postgres: `motors` (dev) and `motors_test` (tests) in the same container on host port 5435.

## 8. Critical engineering rules
1. Never expose customer data across accounts; filter by the authenticated owner, never by a client-supplied id alone.
2. Always enforce resource ownership and role authorization; declare guards on every non-public route.
3. Use database transactions for order, payment and inventory changes.
4. Prevent overselling with atomic inventory updates (conditional `UPDATE … WHERE stock - reserved >= qty`, check affected rows), not read-then-write.
5. Validate all incoming data with DTOs; never trust `body: any`.
6. Never hardcode secrets or credentials, in code, seeds, tests, docs or UI.
7. Never modify production data without explicit approval. Treat any DB other than `motors_test` as precious.
8. Never introduce breaking schema changes without a migration plan the user has approved.
9. Never perform destructive operations (drops, truncates, `migrate reset`, force-push, mass deletes) without explicit approval.
10. Do not return sensitive fields (password hashes, provider refs, internal notes, other users' PII) from any endpoint.

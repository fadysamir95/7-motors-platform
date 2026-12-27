import { BadRequestException, ConflictException, HttpException, Injectable, NotFoundException } from '@nestjs/common';
import { saleStatus } from '../orders/revenue';
import { Prisma } from '@prisma/client';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PrismaService } from '../prisma/prisma.service';
import { COMPATIBILITY_INCLUDE } from './compat-include';
import { AdminProductsQueryDto, CompatibilityDto, CreateProductDto, FacetsQueryDto, MAX_YEAR, OffersQueryDto, ProductsQueryDto, UpdateProductDto } from './dto/product.dto';
import { AuditService } from '../audit/audit.service';
import { ImportProductsDto, ImportRowDto } from './dto/import-products.dto';
import { CreateCategoryDto } from './dto/category.dto';
import { rankedProductIds } from './product-search';
import { removeUnusedPartImages } from './part-images';
import { partFacets } from './facets';
import { offerProducts } from './offers';
import { featuredProducts, productsByIds, type FeaturedKind } from './featured';
import { relatedProducts } from './related';
import { assertValidSale } from './pricing';

type Tx = Prisma.TransactionClient;

const IMPORT_DEFAULT_YEAR_FROM = 2010;

/** undefined stays "leave unchanged"; text that was cleared becomes null. */
const blankToNull = (v: string | undefined) => (v === undefined ? undefined : v.trim() || null);

export type ImportRowResult = { row: number; sku: string; status: 'created' | 'updated' | 'error'; errors?: string[] };

@Injectable()
export class CatalogService {
  constructor(private prisma: PrismaService, private audit: AuditService) {}

  // Categories
  listCategories() {
    return this.prisma.productCategory.findMany({
      include: { translations: true, children: true },
      orderBy: { sortOrder: 'asc' },
    });
  }

  async createCategory(dto: CreateCategoryDto) {
    const cat = await this.prisma.productCategory.create({
      data: { slug: dto.slug, parentId: dto.parentId, sortOrder: dto.sortOrder ?? 0, isActive: dto.isActive ?? true },
    });
    if (dto.nameAr) await this.prisma.productCategoryTranslation.create({ data: { categoryId: cat.id, locale: 'ar', name: dto.nameAr } });
    if (dto.nameEn) await this.prisma.productCategoryTranslation.create({ data: { categoryId: cat.id, locale: 'en', name: dto.nameEn } });
    return cat;
  }

  // Products
  async listProducts(query: ProductsQueryDto) {
    const {
      search, categoryId, modelId, variantId, year, brand, countryOfOrigin, available, minPrice, maxPrice,
      page = 1, limit = 20, sortBy = 'createdAt', sortOrder = 'desc',
    } = query;

    const where: Prisma.ProductWhereInput = { isActive: true, isPublished: true };
    if (categoryId) where.categoryId = categoryId;
    if (brand) where.brand = brand;
    if (countryOfOrigin) where.countryOfOrigin = countryOfOrigin;
    if (minPrice || maxPrice) {
      where.price = { ...(minPrice !== undefined ? { gte: minPrice } : {}), ...(maxPrice !== undefined ? { lte: maxPrice } : {}) };
    }
    // Words in any order, part numbers however they are written, Arabic spelling variants: see product-search.ts.
    const ranked = search ? await rankedProductIds(this.prisma, search) : null;
    if (ranked) {
      if (ranked.length === 0) return { items: [], total: 0, page, limit, totalPages: 0 };
      where.id = { in: ranked };
    }
    if (modelId || year || variantId) {
      where.compatibility = {
        some: {
          modelId: modelId || undefined,
          years: year || variantId ? { some: { year: year || undefined, variantId: variantId || undefined } } : undefined,
        },
      };
    }
    if (available === 'true') {
      where.inventory = { stock: { gt: 0 } };
    }

    const skip = (page - 1) * limit;
    const include = {
      translations: true,
      images: { orderBy: { sortOrder: 'asc' } },
      inventory: true,
      compatibility: { include: COMPATIBILITY_INCLUDE },
    } satisfies Prisma.ProductInclude;

    // A search shows its best matches first, unless the shopper asked for a particular order.
    if (ranked && !query.sortBy) {
      const { items, total } = await this.rankedPage(where, ranked, skip, limit, (ids) => this.prisma.product.findMany({ where: { id: { in: ids } }, include }));
      return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
    }
    if (sortBy === 'popular') {
      const { items, total } = await this.popularPage(where, skip, limit, include);
      return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
    }
    const [items, total] = await Promise.all([
      this.prisma.product.findMany({ where, include, orderBy: { [sortBy]: sortOrder }, skip, take: limit }),
      this.prisma.product.count({ where }),
    ]);
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  /**
   * One page ordered by units sold, most first (`sortBy=popular`). Units are counted over sale-status orders only
   * (orders/revenue.ts: returns and cancellations do not count). An order does not record the vehicle, so a part that fits
   * several models counts its sales as a whole, not only those made for the model being browsed. Parts that never sold come
   * after the ones that did, newest first, and carry `soldUnits: 0` so the page can tell them apart. Reads at most 5,000
   * matching parts, like the facets.
   */
  private async popularPage(where: Prisma.ProductWhereInput, skip: number, limit: number, include: Prisma.ProductInclude) {
    const matching = await this.prisma.product.findMany({ where, select: { id: true }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 5000 });
    const ids = matching.map((p) => p.id);
    const sold = ids.length
      ? await this.prisma.$queryRaw<{ id: string; units: number }[]>(Prisma.sql`
          SELECT oi."productId" AS id, SUM(oi."quantity")::int AS units
          FROM "OrderItem" oi
          JOIN "Order" o ON o."id" = oi."orderId" AND ${saleStatus('o')}
          WHERE oi."productId" = ANY(${ids}::text[])
          GROUP BY oi."productId"`)
      : [];
    const units = new Map(sold.map((r) => [r.id, r.units]));
    const order = [...ids.keys()].sort((a, b) => (units.get(ids[b]) ?? 0) - (units.get(ids[a]) ?? 0) || a - b).map((i) => ids[i]); // equal units keep newest first
    const page = order.slice(skip, skip + limit);
    const position = new Map(page.map((id, i) => [id, i]));
    const rows = page.length ? await this.prisma.product.findMany({ where: { id: { in: page } }, include }) : [];
    const items = rows.sort((a, b) => (position.get(a.id) as number) - (position.get(b.id) as number)).map((r) => ({ ...r, soldUnits: units.get(r.id) ?? 0 }));
    return { items, total: order.length };
  }

  /** One page of a ranked search: the ids that pass the other filters, in rank order, then the full rows for just that page. */
  private async rankedPage<T extends { id: string }>(
    where: Prisma.ProductWhereInput,
    ranked: string[],
    skip: number,
    limit: number,
    load: (ids: string[]) => Promise<T[]>,
  ) {
    const passing = new Set((await this.prisma.product.findMany({ where, select: { id: true } })).map((p) => p.id));
    const order = ranked.filter((id) => passing.has(id));
    const ids = order.slice(skip, skip + limit);
    const position = new Map(ids.map((id, i) => [id, i]));
    const rows = await load(ids);
    return { items: rows.sort((a, b) => (position.get(a.id) as number) - (position.get(b.id) as number)), total: order.length };
  }

  /** Parts a customer may also need next to these (see related.ts). */
  related(ids: string, limit = 4) {
    return relatedProducts(this.prisma, [...new Set(ids.toLowerCase().split(','))], limit);
  }

  /** Parts on sale, best discount first (see offers.ts). */
  offers(query: OffersQueryDto) {
    return offerProducts(this.prisma, query.sort ?? 'discount', query.page ?? 1, query.limit ?? 24);
  }

  /** Categories and brands of one vehicle's parts, for the filters on the vehicle page (see facets.ts). */
  facets(query: FacetsQueryDto) {
    return partFacets(this.prisma, query);
  }

  /** Saved parts (favourites page): visible parts only, in the order asked. */
  byIds(ids: string) {
    return productsByIds(this.prisma, ids.split(",").map((i) => i.trim()).filter(Boolean));
  }

  /** Home page rows: best sellers or new arrivals (see featured.ts). */
  featured(kind: FeaturedKind, limit = 8) {
    return featuredProducts(this.prisma, kind, limit);
  }

  /** What a shopper may see: a part that is switched off or unpublished does not exist for them. */
  async getPublicProduct(id: string) {
    const product = await this.getProduct(id);
    if (!product.isActive || !product.isPublished) throw new NotFoundException('Product not found');
    return product;
  }

  async getProduct(idOrSlug: string) {
    // try id first
    let product = await this.prisma.product.findUnique({
      where: { id: idOrSlug },
      include: {
        translations: true,
        images: { orderBy: { sortOrder: 'asc' } },
        inventory: true,
        compatibility: { include: COMPATIBILITY_INCLUDE },
        category: { include: { translations: true } },
      },
    });
    if (!product) throw new NotFoundException('Product not found');
    return product;
  }

  // ---- write side -------------------------------------------------------------------------------------------

  private rethrowKnown(e: unknown): never {
    if (e instanceof Prisma.PrismaClientKnownRequestError) {
      if (e.code === 'P2002') throw new ConflictException('A product with this SKU already exists');
      if (e.code === 'P2003') throw new ConflictException('This product is used by orders. Deactivate it instead of deleting it');
    }
    throw e;
  }

  private assertTranslations(dto: { translations?: { locale: string; name: string }[] }, required: boolean) {
    if (dto.translations === undefined) {
      if (required) throw new BadRequestException('The Arabic name is required');
      return;
    }
    // The Arabic name is the part's name everywhere in the store; the English one is optional.
    if (!dto.translations.find((t) => t.locale === 'ar')?.name.trim()) throw new BadRequestException('The Arabic name is required');
    if (new Set(dto.translations.map((t) => t.locale)).size !== dto.translations.length) {
      throw new BadRequestException('Each language can only appear once in translations');
    }
  }

  private async assertModelsExist(compatibility?: CompatibilityDto[]) {
    if (!compatibility?.length) return;
    const ids = compatibility.map((c) => c.modelId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('A vehicle model can only appear once in compatibility');
    const found = await this.prisma.vehicleModel.count({ where: { id: { in: ids } } });
    if (found !== ids.length) throw new BadRequestException('Unknown vehicle model in compatibility');
    for (const c of compatibility) {
      const variantIds = c.variantIds ?? [];
      if (new Set(variantIds).size !== variantIds.length) throw new BadRequestException('An engine can only appear once for a vehicle');
      if (!variantIds.length) continue;
      const ok = await this.prisma.vehicleVariant.count({ where: { id: { in: variantIds }, modelId: c.modelId, engineTypeId: { not: null } } });
      if (ok !== variantIds.length) throw new BadRequestException('Unknown engine for this vehicle in compatibility');
    }
  }

  /** Writes translations, images and compatibility. Sections that are not in the payload are left alone; the ones that are replace what was there. */
  private async writeChildren(tx: Tx, productId: string, dto: Pick<CreateProductDto, 'translations' | 'images' | 'compatibility'>) {
    if (dto.translations !== undefined) {
      await tx.productTranslation.deleteMany({ where: { productId } });
      await tx.productTranslation.createMany({
        data: dto.translations.map((t) => ({ productId, locale: t.locale as 'ar' | 'en', name: t.name.trim(), description: t.description?.trim() || null })),
      });
    }
    if (dto.images !== undefined) {
      await tx.productImage.deleteMany({ where: { productId } });
      await tx.productImage.createMany({ data: dto.images.map((url, sortOrder) => ({ productId, url, sortOrder })) });
    }
    if (dto.compatibility !== undefined) {
      await tx.productVehicleCompatibility.deleteMany({ where: { productId } }); // year rows cascade
      for (const c of dto.compatibility) {
        const comp = await tx.productVehicleCompatibility.create({ data: { productId, modelId: c.modelId } });
        if (c.variantIds?.length) {
          // An engine with production years brings them ("present" = this year); one without uses the years typed for the row.
          const variants = await tx.vehicleVariant.findMany({ where: { id: { in: c.variantIds } }, include: { generation: true } });
          const thisYear = new Date().getFullYear();
          const typed = [...new Set(c.years)];
          const rows = variants.flatMap((v) => {
            if (!v.generation) return typed.map((year) => ({ compatibilityId: comp.id, year, variantId: v.id }));
            const from = v.generation.startYear;
            const to = Math.min(v.generation.endYear ?? thisYear, MAX_YEAR);
            return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => ({ compatibilityId: comp.id, year: from + i, variantId: v.id }));
          });
          if (rows.length) await tx.productCompatibilityYear.createMany({ data: rows });
          continue;
        }
        const years = [...new Set(c.years)];
        if (years.length) await tx.productCompatibilityYear.createMany({ data: years.map((year) => ({ compatibilityId: comp.id, year })) });
      }
    }
  }

  async createProduct(dto: CreateProductDto) {
    assertValidSale(dto.price, dto.salePrice);
    this.assertTranslations(dto, true);
    await this.assertModelsExist(dto.compatibility);
    try {
      const id = await this.prisma.$transaction(async (tx) => {
        const product = await tx.product.create({
          data: {
            sku: dto.sku.trim(),
            partCode: dto.partCode?.trim() || null,
            oemReference: dto.oemReference?.trim() || null,
            categoryId: dto.categoryId,
            countryOfOrigin: dto.countryOfOrigin?.trim() || null,
            brand: dto.brand?.trim() || null,
            originalImageUrl: dto.originalImageUrl ?? null,
            brandedConfig: dto.brandedConfig ? (JSON.parse(JSON.stringify(dto.brandedConfig)) as Prisma.InputJsonValue) : undefined,
            price: dto.price,
            salePrice: dto.salePrice,
            isActive: dto.isActive ?? true,
            isPublished: dto.isPublished ?? true,
          },
        });
        await this.writeChildren(tx, product.id, dto);
        const inventory = await tx.inventory.create({ data: { productId: product.id, stock: dto.stock ?? 0, lowStockThreshold: dto.lowStockThreshold, lowStockIgnored: dto.lowStockIgnored ?? false } });
        if (dto.stock) {
          await tx.inventoryMovement.create({ data: { inventoryId: inventory.id, type: 'IN', quantity: dto.stock, note: 'Opening stock' } });
        }
        return product.id;
      });
      return this.getProduct(id);
    } catch (e) {
      this.rethrowKnown(e);
    }
  }

  async updateProduct(id: string, dto: UpdateProductDto) {
    const current = await this.getProduct(id);
    // Only when the change touches a price: the sale price must still be valid against the price that will be in force.
    if (dto.price !== undefined || dto.salePrice !== undefined) {
      assertValidSale(dto.price ?? current.price, dto.salePrice === undefined ? current.salePrice : dto.salePrice);
    }
    this.assertTranslations(dto, false);
    await this.assertModelsExist(dto.compatibility);
    // Photos taken off the part are deleted from disk afterwards (only uploaded ones; links are never touched).
    const before = dto.images === undefined ? [] : (await this.prisma.productImage.findMany({ where: { productId: id }, select: { url: true } })).map((i) => i.url);
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.product.update({
          where: { id },
          data: {
            sku: dto.sku?.trim(),
            partCode: blankToNull(dto.partCode),
            oemReference: blankToNull(dto.oemReference),
            categoryId: dto.categoryId,
            countryOfOrigin: blankToNull(dto.countryOfOrigin),
            brand: blankToNull(dto.brand),
            originalImageUrl: dto.originalImageUrl,
            brandedConfig: dto.brandedConfig === null ? Prisma.DbNull : dto.brandedConfig ? (JSON.parse(JSON.stringify(dto.brandedConfig)) as Prisma.InputJsonValue) : undefined,
            price: dto.price,
            salePrice: dto.salePrice,
            isActive: dto.isActive,
            isPublished: dto.isPublished,
          },
        });
        await this.writeChildren(tx, id, dto);
        if (dto.lowStockThreshold !== undefined || dto.lowStockIgnored !== undefined) {
          await tx.inventory.updateMany({ where: { productId: id }, data: { lowStockThreshold: dto.lowStockThreshold, lowStockIgnored: dto.lowStockIgnored } });
        }
      });
      if (dto.images !== undefined) await removeUnusedPartImages(this.prisma, before.filter((u) => !dto.images!.includes(u)));
      if (dto.originalImageUrl !== undefined && current.originalImageUrl && current.originalImageUrl !== dto.originalImageUrl) await removeUnusedPartImages(this.prisma, [current.originalImageUrl]);
      return this.getProduct(id);
    } catch (e) {
      this.rethrowKnown(e);
    }
  }

  async deleteProduct(id: string, userId?: string) {
    const snapshot = await this.getProduct(id);
    try {
      // The uploaded photo files are kept on purpose: the audit snapshot below is meant to let someone restore the part.
      const deleted = await this.prisma.product.delete({ where: { id } });
      // The whole record is kept in the audit log, so a deletion (by mistake or by someone who should not) can be undone by hand.
      await this.audit
        .log(userId, 'product.delete', 'Product', id, JSON.parse(JSON.stringify({ snapshot })))
        .catch(() => undefined);
      return deleted;
    } catch (e) {
      this.rethrowKnown(e);
    }
  }

  // ---- admin list -------------------------------------------------------------------------------------------

  /** Every product, including inactive and unpublished ones (the public list only shows what shoppers can buy). */
  async adminListProducts(q: AdminProductsQueryDto) {
    const page = q.page ?? 1;
    const limit = q.limit ?? 20;
    const where: Prisma.ProductWhereInput = {};
    if (q.status === 'active') Object.assign(where, { isActive: true, isPublished: true });
    if (q.status === 'inactive') where.isActive = false;
    if (q.status === 'unpublished') Object.assign(where, { isActive: true, isPublished: false });
    if (q.categoryId) where.categoryId = q.categoryId;
    let ranked = q.search ? await rankedProductIds(this.prisma, q.search) : null;
    if (q.lowStock) {
      // Out of stock always; low only against the part's own level, and not when its warning is ignored.
      // `out` = only the sold-out ones, `low` = only the low ones (the dashboard cards), `true` = both.
      // `ignored` = parts whose low-stock warning was switched off, so staff can find them and switch it back on.
      const rows = q.lowStock === 'ignored'
        ? await this.prisma.$queryRaw<{ productId: string }[]>`SELECT "productId" FROM "Inventory" WHERE "lowStockIgnored"`
        : q.lowStock === 'out'
        ? await this.prisma.$queryRaw<{ productId: string }[]>`SELECT "productId" FROM "Inventory" WHERE "stock" <= 0`
        : q.lowStock === 'low'
          ? await this.prisma.$queryRaw<{ productId: string }[]>`SELECT "productId" FROM "Inventory" WHERE "stock" > 0 AND NOT "lowStockIgnored" AND "stock" <= "lowStockThreshold"`
          : await this.prisma.$queryRaw<{ productId: string }[]>`SELECT "productId" FROM "Inventory" WHERE "stock" <= 0 OR (NOT "lowStockIgnored" AND "stock" <= "lowStockThreshold")`;
      const low = new Set(rows.map((r) => r.productId));
      ranked = ranked ? ranked.filter((id) => low.has(id)) : [...low];
    }
    if (ranked) {
      if (ranked.length === 0) return { items: [], total: 0, page, limit, totalPages: 0 };
      where.id = { in: ranked };
    }
    const include = {
      translations: true,
      images: { orderBy: { sortOrder: 'asc' }, take: 1 },
      inventory: true,
      category: { include: { translations: true } },
      _count: { select: { compatibility: true } },
    } satisfies Prisma.ProductInclude;
    if (ranked) {
      const { items, total } = await this.rankedPage(where, ranked, (page - 1) * limit, limit, (ids) => this.prisma.product.findMany({ where: { id: { in: ids } }, include }));
      return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
    }
    const [items, total] = await Promise.all([
      this.prisma.product.findMany({ where, include, orderBy: { updatedAt: 'desc' }, skip: (page - 1) * limit, take: limit }),
      this.prisma.product.count({ where }),
    ]);
    return { items, total, page, limit, totalPages: Math.ceil(total / limit) };
  }

  // ---- CSV import -------------------------------------------------------------------------------------------

  private cleanRow(raw: Record<string, unknown>): Record<string, unknown> {
    // CSV cells are text; blank cells mean "not provided".
    return Object.fromEntries(
      Object.entries(raw)
        .map(([k, v]) => [k, typeof v === 'string' ? v.trim() : v] as const)
        .filter(([, v]) => v !== '' && v !== null && v !== undefined),
    );
  }

  private async parseImportRow(
    raw: Record<string, unknown>,
    models: Map<string, string>,
    categories: Map<string, string>,
    seen: Set<string>,
  ): Promise<{ errors: string[] } | { row: ImportRowDto; categoryId?: string; compatibility?: CompatibilityDto[] }> {
    const row = plainToInstance(ImportRowDto, this.cleanRow(raw));
    // One message per column: a text value in a number column fails several rules at once, so prefer the type message.
    const errors = (await validate(row)).map((e) => {
      const found = e.constraints ?? {};
      const key = Object.keys(found).find((k) => ['isNumber', 'isInt', 'isString'].includes(k)) ?? Object.keys(found)[0];
      return found[key] ?? `${e.property} is invalid`;
    });
    if (row.salePrice !== undefined && Number.isFinite(row.price) && !(row.salePrice > 0 && row.salePrice < row.price)) errors.push('salePrice must be lower than price');
    if (row.sku) {
      const key = row.sku.toLowerCase();
      if (seen.has(key)) errors.push('duplicate SKU in this file');
      seen.add(key);
    }
    let categoryId: string | undefined;
    if (row.category) {
      categoryId = categories.get(row.category.toLowerCase());
      if (!categoryId) errors.push(`unknown category "${row.category}"`);
    }
    let compatibility: CompatibilityDto[] | undefined;
    if (row.models) {
      const from = row.yearFrom ?? IMPORT_DEFAULT_YEAR_FROM;
      const to = row.yearTo ?? new Date().getFullYear();
      if (from > to) errors.push('yearFrom must not be after yearTo');
      const years = Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
      const slugs = [...new Set(row.models.split(/[|,;\s]+/).filter(Boolean).map((m) => m.toLowerCase()))];
      compatibility = [];
      for (const slug of slugs) {
        const modelId = models.get(slug);
        if (!modelId) errors.push(`unknown model "${slug}"`);
        else compatibility.push({ modelId, years });
      }
    }
    return errors.length ? { errors } : { row, categoryId, compatibility };
  }

  private async applyImportRow(
    parsed: { row: ImportRowDto; categoryId?: string; compatibility?: CompatibilityDto[] },
    existing: { id: string; inventory: { id: string; stock: number; reserved: number } | null } | null,
  ): Promise<'created' | 'updated'> {
    const { row, categoryId, compatibility } = parsed;
    const fields = {
      price: row.price,
      salePrice: row.salePrice,
      partCode: row.partCode,
      oemReference: row.oemReference,
      brand: row.brand,
      countryOfOrigin: row.countryOfOrigin,
      categoryId,
    };
    await this.prisma.$transaction(async (tx) => {
      const product = existing
        ? await tx.product.update({ where: { id: existing.id }, data: fields })
        : await tx.product.create({ data: { sku: row.sku, ...fields } });

      for (const [locale, name, description] of [
        ['ar', row.nameAr, row.descAr],
        ['en', row.nameEn, row.descEn],
      ] as const) {
        if (!name) continue;
        await tx.productTranslation.upsert({
          where: { productId_locale: { productId: product.id, locale } },
          update: { name, ...(description ? { description } : {}) },
          create: { productId: product.id, locale, name, description: description ?? null },
        });
      }
      if (compatibility) await this.writeChildren(tx, product.id, { compatibility });

      const inventory = existing?.inventory;
      if (!inventory) {
        const created = await tx.inventory.create({ data: { productId: product.id, stock: row.stock ?? 0 } });
        if (row.stock) await tx.inventoryMovement.create({ data: { inventoryId: created.id, type: 'IN', quantity: row.stock, note: 'CSV import' } });
      } else if (row.stock !== undefined && row.stock !== inventory.stock) {
        if (row.stock < inventory.reserved) throw new BadRequestException(`stock cannot be below the ${inventory.reserved} units already reserved`);
        await tx.inventory.update({ where: { id: inventory.id }, data: { stock: row.stock } });
        await tx.inventoryMovement.create({ data: { inventoryId: inventory.id, type: 'ADJUSTMENT', quantity: row.stock - inventory.stock, note: 'CSV import' } });
      }
    });
    return existing ? 'updated' : 'created';
  }

  /** Creates or updates products by SKU from CSV rows. Each row stands alone: a bad row is reported, the others still apply. */
  async importProducts(dto: ImportProductsDto) {
    const [modelRows, categoryRows] = await Promise.all([
      this.prisma.vehicleModel.findMany({ select: { id: true, slug: true } }),
      this.prisma.productCategory.findMany({ select: { id: true, slug: true } }),
    ]);
    const models = new Map(modelRows.map((m) => [m.slug.toLowerCase(), m.id]));
    const categories = new Map(categoryRows.map((c) => [c.slug.toLowerCase(), c.id]));
    const seen = new Set<string>();
    const results: ImportRowResult[] = [];

    for (const [i, raw] of dto.rows.entries()) {
      const rowNo = i + 1;
      const sku = typeof raw.sku === 'string' ? raw.sku.trim() : '';
      const parsed = await this.parseImportRow(raw, models, categories, seen);
      if ('errors' in parsed) {
        results.push({ row: rowNo, sku, status: 'error', errors: parsed.errors });
        continue;
      }
      const existing = await this.prisma.product.findUnique({
        where: { sku: parsed.row.sku },
        select: { id: true, inventory: { select: { id: true, stock: true, reserved: true } } },
      });
      if (!existing && !parsed.row.nameAr) {
        results.push({ row: rowNo, sku, status: 'error', errors: ['nameAr (the Arabic name) is required for a new product'] });
        continue;
      }
      if (dto.dryRun) {
        results.push({ row: rowNo, sku, status: existing ? 'updated' : 'created' });
        continue;
      }
      try {
        results.push({ row: rowNo, sku, status: await this.applyImportRow(parsed, existing) });
      } catch (e) {
        results.push({ row: rowNo, sku, status: 'error', errors: [e instanceof HttpException ? e.message : 'Could not save this row'] });
      }
    }

    const count = (status: ImportRowResult['status']) => results.filter((r) => r.status === status).length;
    return { dryRun: Boolean(dto.dryRun), summary: { created: count('created'), updated: count('updated'), failed: count('error') }, results };
  }
}

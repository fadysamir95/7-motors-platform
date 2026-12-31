import { BadRequestException, Controller, Get, Header, Post, Patch, Delete, Body, Param, Query, UploadedFile, UseGuards, UseInterceptors, HttpCode } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { CatalogService } from './catalog.service';
import { AdminProductsQueryDto, CreateProductDto, ByIdsQueryDto, FacetsQueryDto, FeaturedQueryDto, OffersQueryDto, ProductsQueryDto, RelatedQueryDto, UpdateProductDto } from './dto/product.dto';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ImportProductsDto } from './dto/import-products.dto';
import { CreateCategoryDto } from './dto/category.dto';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { Roles } from '../auth/decorators/roles.decorator';
import { RolesGuard } from '../auth/guards/roles.guard';
import { MAX_IMAGE_BYTES } from '../vehicles/vehicle-images';
import { savePartImage } from './part-images';
import { BrandedImageDto } from './dto/branded-image.dto';
import { BrandedImageService } from './branded/branded-image.service';
import { CreateSearchMissDto, SearchMissesQueryDto } from './dto/search-miss.dto';
import { SearchMissesService } from './search-misses.service';

@Controller()
export class CatalogController {
  constructor(private service: CatalogService, private branded: BrandedImageService, private misses: SearchMissesService) {}

  /** A store search that found nothing, so staff know what shoppers look for. Answers the same whether stored or not. */
  @Post('products/search-misses')
  @HttpCode(204)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  recordSearchMiss(@Body() dto: CreateSearchMissDto) {
    return this.misses.record(dto);
  }

  @Get('admin/search-misses')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  searchMisses(@Query() query: SearchMissesQueryDto) {
    return this.misses.report(query.days);
  }

  @Get('categories')
  categories() {
    return this.service.listCategories();
  }

  @Post('categories')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  createCategory(@Body() dto: CreateCategoryDto) {
    return this.service.createCategory(dto);
  }

  @Get('products')
  listProducts(@Query() query: ProductsQueryDto) {
    return this.service.listProducts(query);
  }

  /** Parts a customer may also need next to the given part(s). Declared before products/:id so "related" is not read as an id. */
  @Get('products/related')
  @Header('Cache-Control', 'public, max-age=60')
  related(@Query() query: RelatedQueryDto) {
    return this.service.related(query.ids, query.limit);
  }

  /** Parts on sale. Declared before products/:id so "offers" is not read as an id. */
  @Get('products/offers')
  @Header('Cache-Control', 'public, max-age=60')
  offers(@Query() query: OffersQueryDto) {
    return this.service.offers(query);
  }

  /** Filter choices for one vehicle. Declared before products/:id so "facets" is not read as an id. */
  @Get('products/facets')
  @Header('Cache-Control', 'public, max-age=60')
  facets(@Query() query: FacetsQueryDto) {
    return this.service.facets(query);
  }

  /** The shopper's saved parts. Declared before products/:id so "by-ids" is not read as an id. */
  @Get('products/by-ids')
  @Header('Cache-Control', 'public, max-age=30')
  byIds(@Query() query: ByIdsQueryDto) {
    return this.service.byIds(query.ids);
  }

  /** Home page rows (best sellers, new arrivals). Declared before products/:id so "featured" is not read as an id. */
  @Get('products/featured')
  @Header('Cache-Control', 'public, max-age=60')
  featured(@Query() query: FeaturedQueryDto) {
    return this.service.featured(query.kind, query.limit);
  }

  /** Staff view of the catalog: includes inactive and unpublished products. */
  @Get('admin/products')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  adminProducts(@Query() query: AdminProductsQueryDto) {
    return this.service.adminListProducts(query);
  }

  /**
   * Uploads one photo (multipart field "file") and returns its address, to be put in a part's `images`. It is stored
   * before the part is saved, so a part can be created with its photos in one go.
   */
  @Post('admin/products/images')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: MAX_IMAGE_BYTES, files: 1, fields: 0 } }))
  async uploadImage(@UploadedFile() file?: { buffer: Buffer }) {
    if (!file) throw new BadRequestException('Send the photo in a "file" field');
    return { url: await savePartImage(file.buffer) };
  }

  /**
   * 7 MOTORS branded image: the photo uploaded through `admin/products/images` is placed on the brand template with the
   * part's names and features. `preview` returns a smaller copy as a data URL and stores nothing; `branded-image`
   * stores the full-size JPEG and returns its address (the caller then saves it in the part's images).
   */
  @Post('admin/products/branded-image/preview')
  @Throttle({ default: { limit: 40, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  brandedPreview(@Body() dto: BrandedImageDto) {
    return this.branded.preview(dto);
  }

  @Post('admin/products/branded-image')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  brandedGenerate(@Body() dto: BrandedImageDto) {
    return this.branded.generate(dto);
  }

  @Post('products/import')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  importProducts(@Body() dto: ImportProductsDto) {
    return this.service.importProducts(dto);
  }

  @Get('admin/products/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  adminProduct(@Param('id') id: string) {
    return this.service.getProduct(id);
  }

  @Get('products/:id')
  getProduct(@Param('id') id: string) {
    return this.service.getPublicProduct(id);
  }

  @Post('products')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  createProduct(@Body() dto: CreateProductDto) {
    return this.service.createProduct(dto);
  }

  @Patch('products/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN', 'INVENTORY_MANAGER')
  updateProduct(@Param('id') id: string, @Body() dto: UpdateProductDto) {
    return this.service.updateProduct(id, dto);
  }

  /** Deleting is for administrators only; inventory managers can deactivate a part instead. */
  @Delete('products/:id')
  @UseGuards(JwtAuthGuard, RolesGuard)
  @Roles('SUPER_ADMIN', 'ADMIN')
  deleteProduct(@Param('id') id: string, @CurrentUser() user: { id: string }) {
    return this.service.deleteProduct(id, user.id);
  }
}

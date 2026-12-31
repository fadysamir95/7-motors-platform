import { Injectable } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { CatalogService } from './catalog.service';
import { CreateSearchMissDto } from './dto/search-miss.dto';
import { searchTerms } from './product-search';

/** New word/vehicle rows accepted per day, so a flood of made-up searches cannot grow the table without end. */
const MAX_NEW_ROWS_PER_DAY = 2000;
const DAY_MS = 86_400_000;
const REPORT_LIMIT = 100;

const EASTERN_DIGITS = /[\u0660-\u0669\u06f0-\u06f9]/g;
const westernDigits = (text: string) => text.replace(EASTERN_DIGITS, (d) => String(d.charCodeAt(0) & 0xf));

/** An e-mail address or an Egyptian mobile number typed into the search box: such a search is not stored at all. */
export function looksPersonal(text: string): boolean {
  if (text.includes('@')) return true;
  return /(?:(?:\+|00)?20|0)1[0125]\d{8}/.test(westernDigits(text).replace(/[\s\-().]/g, ''));
}

const cairoDay = (time: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo' }).format(new Date(time));

@Injectable()
export class SearchMissesService {
  constructor(private prisma: PrismaService, private catalog: CatalogService) {}

  async record(dto: CreateSearchMissDto): Promise<void> {
    const display = dto.q.trim().replace(/\s+/g, ' ');
    const term = searchTerms(display).join(' ');
    if (term.length < 2 || looksPersonal(display)) return;

    // The browser's word is not taken for it: the same search is run again and must really find nothing.
    const vehicle = dto.filtered ? { modelId: dto.modelId, variantId: dto.variantId, year: dto.year } : {};
    const found = await this.catalog.listProducts({ search: display, ...vehicle, page: 1, limit: 1 });
    if (found.total > 0) return;

    const day = cairoDay(Date.now());
    let modelId = '';
    if (dto.modelId && (await this.prisma.vehicleModel.count({ where: { id: dto.modelId } }))) modelId = dto.modelId;

    const known = await this.prisma.searchMiss.count({ where: { day, term, modelId } });
    if (!known && (await this.prisma.searchMiss.count({ where: { day } })) >= MAX_NEW_ROWS_PER_DAY) return;

    // One statement, so two shoppers searching the same words at once are both counted.
    await this.prisma.$executeRaw`
      INSERT INTO "SearchMiss" ("id", "day", "term", "display", "modelId")
      VALUES (${randomUUID()}, ${day}, ${term}, ${display}, ${modelId})
      ON CONFLICT ("day", "term", "modelId")
      DO UPDATE SET "count" = "SearchMiss"."count" + 1, "display" = EXCLUDED."display", "lastAt" = CURRENT_TIMESTAMP`;
  }

  /** The most searched missing words of the last `days` Cairo days (today included), with the cars they were for. */
  async report(days = 30) {
    const from = cairoDay(Date.now() - (days - 1) * DAY_MS);
    const where = { day: { gte: from } };
    const top = await this.prisma.searchMiss.groupBy({
      by: ['term'],
      where,
      _sum: { count: true },
      _max: { lastAt: true },
      orderBy: [{ _sum: { count: 'desc' } }, { _max: { lastAt: 'desc' } }, { term: 'asc' }],
      take: REPORT_LIMIT,
    });
    const rows = await this.prisma.searchMiss.findMany({
      where: { ...where, term: { in: top.map((t) => t.term) } },
      orderBy: { lastAt: 'desc' },
    });
    const models = await this.prisma.vehicleModel.findMany({
      where: { id: { in: rows.map((r) => r.modelId).filter(Boolean) } },
      select: { id: true, name: true },
    });
    const names = new Map(models.map((m) => [m.id, m.name]));

    return {
      from,
      days,
      items: top.map((t) => {
        const own = rows.filter((r) => r.term === t.term);
        const cars = new Map<string, number>();
        for (const r of own) {
          const name = names.get(r.modelId);
          if (name) cars.set(name, (cars.get(name) ?? 0) + r.count);
        }
        return {
          term: own[0]?.display ?? t.term,
          count: t._sum.count ?? 0,
          lastAt: t._max.lastAt,
          vehicles: [...cars].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count),
        };
      }),
    };
  }
}

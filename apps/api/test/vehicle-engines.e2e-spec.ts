import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { PrismaService } from '../src/prisma/prisma.service';
import { createTestApp } from './create-test-app';

/** A vehicle version lists its engine capacities, each with the production years of its generation row (if any). */
describe('Vehicles: engine variants (e2e)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const run = randomUUID().slice(0, 8);
  let modelId: string;
  const engineIds: string[] = [];

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
    modelId = (await prisma.vehicleModel.create({ data: { slug: `eng-${run}`, name: `Renault Eng ${run}` } })).id;
    const withYears = await prisma.engineType.create({ data: { name: `1200 CC ${run}`, capacity: '1200' } });
    const noYears = await prisma.engineType.create({ data: { name: `1600 CC ${run}`, capacity: '1600' } });
    engineIds.push(withYears.id, noYears.id);
    const gen = await prisma.vehicleGeneration.create({ data: { modelId, name: `1200 CC ${run}`, startYear: 2017, endYear: 2020 } });
    await prisma.vehicleVariant.create({ data: { modelId, engineTypeId: withYears.id, generationId: gen.id } });
    await prisma.vehicleVariant.create({ data: { modelId, engineTypeId: noYears.id } });
  });

  afterAll(async () => {
    await prisma.vehicleModel.deleteMany({ where: { id: modelId } }); // generations and variants cascade
    await prisma.engineType.deleteMany({ where: { id: { in: engineIds } } });
    await app.close();
  });

  it('returns each engine with its name and the generation years, and null years when none are stored', async () => {
    const res = await request(app.getHttpServer()).get(`/vehicles/${modelId}`);
    expect(res.status).toBe(200);
    const byName = Object.fromEntries(
      (res.body.variants as { engineType: { name: string }; generation: { startYear: number; endYear: number | null } | null }[]).map((v) => [v.engineType.name, v.generation]),
    );
    expect(byName[`1200 CC ${run}`]).toMatchObject({ startYear: 2017, endYear: 2020 });
    expect(byName[`1600 CC ${run}`]).toBeNull();
  });
});

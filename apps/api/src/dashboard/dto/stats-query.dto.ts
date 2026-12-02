import { IsIn, IsOptional, Matches } from 'class-validator';

export const STATS_PRESETS = ['today', 'yesterday', '7d', '30d', 'month', 'lastMonth', 'year', 'custom'] as const;
export const STATS_BUCKETS = ['day', 'week', 'month'] as const;
export type StatsPreset = (typeof STATS_PRESETS)[number];
export type StatsBucket = (typeof STATS_BUCKETS)[number];

/** The period of the dashboard statistics, as Cairo calendar days. `from` and `to` are used only by `custom`. */
export class StatsQueryDto {
  @IsOptional() @IsIn(STATS_PRESETS) preset?: StatsPreset;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from must be in YYYY-MM-DD form' }) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to must be in YYYY-MM-DD form' }) to?: string;
  @IsOptional() @IsIn(STATS_BUCKETS) bucket?: StatsBucket;
}

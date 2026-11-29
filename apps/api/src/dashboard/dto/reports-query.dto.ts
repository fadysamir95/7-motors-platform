import { IsOptional, Matches } from 'class-validator';

/** The period of a sales report, as Cairo calendar days. Both ends are optional: the default is the last 30 days. */
export class ReportsQueryDto {
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'from must be in YYYY-MM-DD form' }) from?: string;
  @IsOptional() @Matches(/^\d{4}-\d{2}-\d{2}$/, { message: 'to must be in YYYY-MM-DD form' }) to?: string;
}

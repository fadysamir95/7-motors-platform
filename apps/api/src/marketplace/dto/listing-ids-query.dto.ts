import { IsString, Matches } from 'class-validator';

const ID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';

/** GET /marketplace/listings/by-ids: the cars a visitor picked for comparison (1 to 3 listing ids, separated by commas). */
export class ListingIdsQueryDto {
  @IsString() @Matches(new RegExp(`^${ID}(,${ID}){0,2}$`, 'i'), { message: 'ids must be 1 to 3 listing ids separated by commas' }) ids: string;
}

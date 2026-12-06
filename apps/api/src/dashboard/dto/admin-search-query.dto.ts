import { IsString, MaxLength } from 'class-validator';

/** The text of the staff search box. Short or empty text is allowed (it just finds nothing); the length is capped. */
export class AdminSearchQueryDto {
  @IsString() @MaxLength(100) q!: string;
}

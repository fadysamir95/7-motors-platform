import { Transform } from 'class-transformer';
import { Matches, MaxLength } from 'class-validator';

/** Pasted values often carry spaces around them. */
const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** What a customer types to follow an order: the number from the confirmation page and the phone used when ordering. */
export class TrackOrderDto {
  @trim() @Matches(/^[A-Za-z0-9-]{6,40}$/, { message: 'orderNumber looks wrong' }) orderNumber: string;
  @trim() @MaxLength(30) @Matches(/^[0-9+\-\s()]{7,20}$/, { message: 'phone must be a valid phone number' }) phone: string;
}

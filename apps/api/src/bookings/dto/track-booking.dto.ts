import { Transform } from 'class-transformer';
import { Matches, MaxLength } from 'class-validator';

/** Pasted values often carry spaces around them. */
const trim = () => Transform(({ value }) => (typeof value === 'string' ? value.trim() : value));

/** What a customer types to follow a service booking: the reference from the confirmation and the phone used when booking. */
export class TrackBookingDto {
  @trim() @Matches(/^[A-Za-z0-9-]{6,40}$/, { message: 'bookingRef looks wrong' }) bookingRef: string;
  @trim() @MaxLength(30) @Matches(/^[0-9+\-\s()]{7,20}$/, { message: 'phone must be a valid phone number' }) phone: string;
}

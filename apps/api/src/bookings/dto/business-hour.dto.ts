import { IsBoolean, Matches } from 'class-validator';

/** Appointments are hourly, so opening and closing times are whole hours between 08:00 and 20:00. */
const WHOLE_HOUR = /^(0[89]|1[0-9]|20):00$/;

export class UpdateBusinessHourDto {
  @IsBoolean() isClosed: boolean;
  @Matches(WHOLE_HOUR, { message: 'openTime must be a whole hour between 08:00 and 20:00, like 09:00' }) openTime: string;
  @Matches(WHOLE_HOUR, { message: 'closeTime must be a whole hour between 08:00 and 20:00, like 17:00' }) closeTime: string;
}

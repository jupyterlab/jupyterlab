// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

/**
 * A list of time units with their associated value in milliseconds.
 */
const UNITS: { name: Intl.RelativeTimeFormatUnit; milliseconds: number }[] = [
  { name: 'years', milliseconds: 365 * 24 * 60 * 60 * 1000 },
  { name: 'months', milliseconds: 30 * 24 * 60 * 60 * 1000 },
  { name: 'days', milliseconds: 24 * 60 * 60 * 1000 },
  { name: 'hours', milliseconds: 60 * 60 * 1000 },
  { name: 'minutes', milliseconds: 60 * 1000 },
  { name: 'seconds', milliseconds: 1000 }
];

/**
 * The namespace for date functions.
 */
export namespace Time {
  export type HumanStyle = Intl.ResolvedRelativeTimeFormatOptions['style'];

  /**
   * The server's time minus the browser's time, in milliseconds.
   */
  let serverTimeOffset = 0;

  /**
   * The options for `formatHuman()`.
   */
  export interface IFormatHumanOptions {
    /**
     * Whether the value was stamped by the server's clock, such as the time a
     * file was modified. It is then compared with the server's current time,
     * as estimated with `setServerTimeOffset()`. Defaults to false.
     */
    serverTime?: boolean;
  }

  /**
   * Convert a timestring to a human readable string (e.g. 'two minutes ago').
   *
   * @param value - The date timestring or date object.
   *
   * @param format - The style of the relative time.
   *
   * @param options - Pass `serverTime: true` for a time from the server.
   *
   * @returns A formatted date.
   */
  export function formatHuman(
    value: string | Date,
    format: HumanStyle = 'long',
    options: IFormatHumanOptions = {}
  ): string {
    const lang = document.documentElement.lang || 'en';
    const formatter = new Intl.RelativeTimeFormat(lang, {
      numeric: 'auto',
      style: format
    });
    const offset = options.serverTime ? serverTimeOffset : 0;
    const delta = new Date(value).getTime() - (Date.now() + offset);
    for (let unit of UNITS) {
      const amount = Math.trunc(delta / unit.milliseconds);
      if (amount === 0) {
        continue;
      }
      return formatter.format(amount, unit.name);
    }
    return formatter.format(0, 'seconds');
  }

  /**
   * Get the estimated offset of the server's clock from the browser's clock.
   *
   * @returns The server's time minus the browser's time, in milliseconds.
   */
  export function getServerTimeOffset(): number {
    return serverTimeOffset;
  }

  /**
   * Set the estimated offset of the server's clock from the browser's clock.
   *
   * @param offset - The server's time minus the browser's time, in
   *   milliseconds.
   *
   * #### Notes
   * The default drive sets it from the responses of the server. `formatHuman()`
   * applies it to times passed with `serverTime: true`, so that a file saved a
   * moment ago reads "now" even if the two clocks differ.
   */
  export function setServerTimeOffset(offset: number): void {
    serverTimeOffset = offset;
  }

  /**
   * Convenient helper to convert a timestring to a date format.
   *
   * @param value - The date timestring or date object.
   *
   * @returns A formatted date.
   */
  export function format(value: string | Date): string {
    const lang = document.documentElement.lang || 'en';
    const formatter = new Intl.DateTimeFormat(lang, {
      dateStyle: 'short',
      timeStyle: 'short'
    });
    return formatter.format(new Date(value));
  }
}

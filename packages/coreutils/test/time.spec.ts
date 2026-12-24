// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { Time } from '@jupyterlab/coreutils';

/**
 * Count the formatters of an Intl type that `fn` creates.
 *
 * The constructor is wrapped in a proxy that counts the calls and creates a
 * real formatter, so the code under test works as usual.
 */
function countFormatters(
  name: 'DateTimeFormat' | 'RelativeTimeFormat',
  fn: () => void
): number {
  const original = Intl[name];
  let count = 0;
  const counting = new Proxy(original, {
    construct(target, args) {
      count++;
      return Reflect.construct(target, args);
    }
  });
  Object.defineProperty(Intl, name, { value: counting, configurable: true });
  try {
    fn();
  } finally {
    Object.defineProperty(Intl, name, { value: original, configurable: true });
  }
  return count;
}

/**
 * Run `fn` with the language of the document set to `lang`.
 */
function withDocumentLanguage(lang: string, fn: () => void): void {
  const previous = document.documentElement.lang;
  document.documentElement.lang = lang;
  try {
    fn();
  } finally {
    document.documentElement.lang = previous;
  }
}

describe('@jupyterlab/coreutils', () => {
  describe('Time', () => {
    describe('.formatHuman()', () => {
      it('should convert a time to a human readable string', () => {
        const date = new Date();
        date.setSeconds(date.getSeconds() - 10);
        const value = Time.formatHuman(date);
        expect(value).toContain('seconds ago');
        date.setMinutes(date.getMinutes() - 3);
        expect(Time.formatHuman(date.toISOString())).toBe('3 minutes ago');
      });

      it('should show a time less than a second in the future as now', () => {
        jest.useFakeTimers();
        try {
          expect(Time.formatHuman(new Date(Date.now() + 500))).toBe('now');
        } finally {
          jest.useRealTimers();
        }
      });

      it('should show a later time in the future in its largest whole unit', () => {
        jest.useFakeTimers();
        try {
          const now = Date.now();
          expect(Time.formatHuman(new Date(now + 30 * 1000))).toBe(
            'in 30 seconds'
          );
          expect(Time.formatHuman(new Date(now + 10 * 60 * 1000))).toBe(
            'in 10 minutes'
          );
          expect(
            Time.formatHuman(new Date(now + 2 * 24 * 60 * 60 * 1000))
          ).toBe('in 2 days');
        } finally {
          jest.useRealTimers();
        }
      });

      it('should reuse its formatter for the same language and style', () => {
        const created = countFormatters('RelativeTimeFormat', () => {
          for (let i = 0; i < 3; i++) {
            Time.formatHuman(new Date(Date.now() - 3 * 60 * 1000));
          }
        });
        expect(created).toBeLessThanOrEqual(1);
      });

      it('should use the language of the document', () => {
        const date = new Date(Date.now() - 3.5 * 60 * 1000);
        withDocumentLanguage('de', () => {
          expect(Time.formatHuman(date)).toBe('vor 3 Minuten');
        });
        withDocumentLanguage('en', () => {
          expect(Time.formatHuman(date)).toBe('3 minutes ago');
        });
      });
    });

    describe('.format()', () => {
      it('should reuse its formatter for the same language', () => {
        const created = countFormatters('DateTimeFormat', () => {
          for (let i = 0; i < 3; i++) {
            Time.format(new Date());
          }
        });
        expect(created).toBeLessThanOrEqual(1);
      });

      it('should use the language of the document', () => {
        const date = new Date(2026, 11, 10, 17, 30);
        const options: Intl.DateTimeFormatOptions = {
          dateStyle: 'short',
          timeStyle: 'short'
        };
        withDocumentLanguage('de', () => {
          expect(Time.format(date)).toBe(
            new Intl.DateTimeFormat('de', options).format(date)
          );
        });
        withDocumentLanguage('en', () => {
          expect(Time.format(date)).toBe(
            new Intl.DateTimeFormat('en', options).format(date)
          );
        });
      });
    });
  });
});

// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { Time } from '@jupyterlab/coreutils';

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
    });
  });
});

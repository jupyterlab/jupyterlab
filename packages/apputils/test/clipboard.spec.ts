// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { Clipboard } from '@jupyterlab/apputils';
import { MimeData } from '@lumino/coreutils';

describe('@jupyterlab/apputils', () => {
  describe('Clipboard', () => {
    describe('#copyToSystem()', () => {
      const originalClipboard = Object.getOwnPropertyDescriptor(
        navigator,
        'clipboard'
      );
      let execCommand: jest.Mock;

      function mockClipboard(writeText: jest.Mock | undefined): void {
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: writeText ? { writeText } : undefined
        });
      }

      beforeEach(() => {
        execCommand = jest.fn(() => true);
        document.execCommand = execCommand;
        // jsdom does not implement the selection APIs generateEvent uses.
        jest.spyOn(document, 'createRange').mockReturnValue({
          selectNodeContents: jest.fn(),
          cloneRange: jest.fn()
        } as unknown as Range);
        jest.spyOn(window, 'getSelection').mockReturnValue({
          rangeCount: 0,
          removeAllRanges: jest.fn(),
          addRange: jest.fn(),
          getRangeAt: jest.fn()
        } as unknown as Selection);
      });

      afterEach(() => {
        if (originalClipboard) {
          Object.defineProperty(navigator, 'clipboard', originalClipboard);
        } else {
          delete (navigator as { clipboard?: unknown }).clipboard;
        }
        jest.restoreAllMocks();
      });

      it('should write a string with the Clipboard API', async () => {
        const writeText = jest.fn(() => Promise.resolve());
        mockClipboard(writeText);

        Clipboard.copyToSystem('hello\nworld');
        await Promise.resolve();

        expect(writeText).toHaveBeenCalledTimes(1);
        expect(writeText).toHaveBeenCalledWith('hello\nworld');
        expect(execCommand).not.toHaveBeenCalled();
      });

      it('should write an empty string with the Clipboard API', async () => {
        const writeText = jest.fn(() => Promise.resolve());
        mockClipboard(writeText);

        Clipboard.copyToSystem('');
        await Promise.resolve();

        expect(writeText).toHaveBeenCalledWith('');
        expect(execCommand).not.toHaveBeenCalled();
      });

      it('should fall back to the copy event when writeText rejects', async () => {
        const writeText = jest.fn(() =>
          Promise.reject(new Error('not allowed'))
        );
        mockClipboard(writeText);
        jest.spyOn(console, 'warn').mockImplementation(() => undefined);

        Clipboard.copyToSystem('hello');
        // Flush the rejection handler.
        await Promise.resolve();
        await Promise.resolve();

        expect(writeText).toHaveBeenCalledWith('hello');
        expect(execCommand).toHaveBeenCalledWith('copy');
      });

      it('should use the copy event when the Clipboard API is unavailable', () => {
        mockClipboard(undefined);

        Clipboard.copyToSystem('hello');

        expect(execCommand).toHaveBeenCalledWith('copy');
      });

      it('should keep MimeData on the copy event path', async () => {
        const writeText = jest.fn(() => Promise.resolve());
        mockClipboard(writeText);
        const data = new MimeData();
        data.setData('text/plain', 'hello');

        Clipboard.copyToSystem(data);
        await Promise.resolve();

        expect(writeText).not.toHaveBeenCalled();
        expect(execCommand).toHaveBeenCalledWith('copy');
      });
    });
  });
});

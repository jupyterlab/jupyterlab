/*
 * Copyright (c) Jupyter Development Team.
 * Distributed under the terms of the Modified BSD License.
 */

import { ServerConnection } from '@jupyterlab/services';
import { Printing } from '@jupyterlab/apputils';
import { Panel, Widget } from '@lumino/widgets';

const interceptSettings = async (
  callback: () => Promise<void>
): Promise<ServerConnection.ISettings> => {
  let capturedSettings: ServerConnection.ISettings | undefined;
  const originalMakeRequest = ServerConnection.makeRequest;

  ServerConnection.makeRequest = (
    url: string,
    init: RequestInit,
    settings: ServerConnection.ISettings
  ) => {
    capturedSettings = settings;
    throw new Error(
      'Settings successfully captured, now interrupting subsequent logic'
    );
  };

  try {
    await callback();
    throw new Error(
      'Expected the callback function to generate a request which should throw'
    );
  } catch (error) {
    // Expected to throw
  } finally {
    ServerConnection.makeRequest = originalMakeRequest;
  }

  return capturedSettings!;
};

describe('@jupyterlab/apputils', () => {
  describe('Printing.printContent', () => {
    afterEach(() => {
      jest.restoreAllMocks();
    });

    it('should mark an element and its ancestors only while printing', async () => {
      const panel = new Panel();
      const widget = new Widget();
      const sibling = new Widget();
      panel.addWidget(widget);
      panel.addWidget(sibling);
      Widget.attach(panel, document.body);
      const marked: Element[] = [];
      const print = jest.spyOn(window, 'print').mockImplementation(() => {
        marked.push(...document.querySelectorAll('.jp-mod-printAncestor'));
        expect(widget.hasClass('jp-mod-printTarget')).toBe(true);
        window.dispatchEvent(new Event('afterprint'));
      });

      await Printing.printContent(widget.node);

      expect(print).toHaveBeenCalledTimes(1);
      expect(marked).toEqual([
        document.documentElement,
        document.body,
        panel.node
      ]);
      expect(document.querySelector('.jp-mod-printAncestor')).toBeNull();
      expect(widget.hasClass('jp-mod-printTarget')).toBe(false);
      panel.dispose();
    });

    it('should print an HTML string in an iframe', () => {
      const print = jest.spyOn(window, 'print').mockImplementation();

      void Printing.printContent('<p>Printed</p>');

      const iframe = document.body.querySelector('iframe');
      expect(iframe?.srcdoc).toBe('<p>Printed</p>');
      expect(print).not.toHaveBeenCalled();
      iframe?.remove();
    });
  });

  describe('Printing.printURL', () => {
    it('should use custom server settings when provided', async () => {
      const customBaseUrl = 'http://custom-server:8888/';
      const customSettings = ServerConnection.makeSettings({
        baseUrl: customBaseUrl
      });

      const capturedSettings = await interceptSettings(() =>
        Printing.printURL('http://example.com/document.pdf', customSettings)
      );

      // Verify that the custom settings were used
      expect(capturedSettings).toBe(customSettings);
      expect(capturedSettings.baseUrl).toBe('http://custom-server:8888/');
    });

    it('should use default server settings when none provided', async () => {
      const capturedSettings = await interceptSettings(() =>
        Printing.printURL('http://example.com/document.pdf')
      );

      // Verify that settings were provided (not undefined)
      expect(capturedSettings).toBeDefined();
      expect(capturedSettings.baseUrl).toBe(
        ServerConnection.makeSettings().baseUrl
      );
    });
  });
});

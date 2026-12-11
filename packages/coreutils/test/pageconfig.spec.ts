// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { compareVersions, PageConfig } from '@jupyterlab/coreutils';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

describe('@jupyterlab/coreutils', () => {
  describe('PageConfig', () => {
    beforeEach(() => {
      PageConfig.setOption('foo', 'bar');
      PageConfig.setOption('workspace', PageConfig.defaultWorkspace);
    });

    describe('#getOption()', () => {
      it('should get a known option', () => {
        expect(PageConfig.getOption('foo')).toBe('bar');
      });

      it('should return an empty string for an unknown option', () => {
        expect(PageConfig.getOption('bar')).toBe('');
      });
    });

    describe('#getOption() without a page config element', () => {
      const argv = process.argv;
      let configPath: string;

      beforeEach(() => {
        const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pageconfig-'));
        configPath = path.join(dir, 'config.json');
        fs.writeFileSync(configPath, JSON.stringify({ foo: 'from file' }));
      });

      afterEach(() => {
        process.argv = argv;
      });

      // A fresh copy of the module, which has not read any config yet.
      function getFreshOption(name: string): string {
        let value = '';
        jest.isolateModules(() => {
          const fresh = require('@jupyterlab/coreutils');
          value = fresh.PageConfig.getOption(name);
        });
        return value;
      }

      it('should read the file given as --jupyter-config-data=<path>', () => {
        process.argv = [
          ...argv.slice(0, 2),
          `--jupyter-config-data=${configPath}`
        ];
        expect(getFreshOption('foo')).toBe('from file');
      });

      it('should read the file given as --jupyter-config-data <path>', () => {
        process.argv = [
          ...argv.slice(0, 2),
          '--jupyter-config-data',
          configPath
        ];
        expect(getFreshOption('foo')).toBe('from file');
      });
    });

    describe('#setOption()', () => {
      it('should get last option value and set it to the passed value', () => {
        expect(PageConfig.setOption('foo', 'bar1')).toBe('bar');
      });

      it('should get a known option', () => {
        expect(PageConfig.getOption('foo')).toBe('bar');
      });

      it('should add a new option', () => {
        expect(PageConfig.setOption('bar', 'foo')).toBe('');
      });

      it('should get a different known option', () => {
        expect(PageConfig.getOption('bar')).toBe('foo');
      });
    });

    describe('#getBaseUrl()', () => {
      it('should get the base url of the page', () => {
        // The value was passed as a command line arg.
        expect(PageConfig.getBaseUrl()).toContain('http://localhost');
      });
    });

    describe('#getWsUrl()', () => {
      it('should get the base ws url of the page', () => {
        // The value was passed as a command line arg.
        const expected = 'ws' + PageConfig.getBaseUrl().slice(4);
        expect(PageConfig.getWsUrl()).toBe(expected);
      });

      it('should handle a good base url', () => {
        const url = 'http://foo.com';
        expect(PageConfig.getWsUrl(url)).toBe('ws://foo.com/');
      });

      it('should be an empty string for a bad base url', () => {
        const url = 'blargh://foo.com';
        expect(PageConfig.getWsUrl(url)).toBe('');
      });
    });

    describe('#getUrl()', () => {
      const path = '/path/to/file.ext';

      it('should return shortest url by default', () => {
        const url = PageConfig.getUrl({});
        expect(url).toEqual('http://localhost/lab');
      });

      it('should return a local shareable url if shareUrl is undefined', () => {
        const url = PageConfig.getUrl({
          workspace: PageConfig.defaultWorkspace,
          treePath: path,
          toShare: true
        });

        expect(url).toEqual(`http://localhost/lab/tree${path}`);
      });

      it('should honor an explicit workspace option over the page config value', () => {
        PageConfig.setOption('workspace', 'config-ws');
        const url = PageConfig.getUrl({ workspace: 'options-ws' });
        expect(url).toEqual('http://localhost/lab/workspaces/options-ws');
      });

      it('should fall back to the page config workspace when option is absent', () => {
        PageConfig.setOption('workspace', 'config-ws');
        const url = PageConfig.getUrl({});
        expect(url).toEqual('http://localhost/lab/workspaces/config-ws');
      });

      it('should URL-encode a workspace name that contains special characters', () => {
        const url = PageConfig.getUrl({ workspace: 'my ws/with spaces' });
        expect(url).toEqual(
          'http://localhost/lab/workspaces/my%20ws%2Fwith%20spaces'
        );
      });

      describe('hub environment', () => {
        const shareUrl = 'http://hub.host.lab/hub/user-redirect';

        beforeEach(() => {
          PageConfig.setOption('shareUrl', shareUrl);
        });

        it('should return a non-local shareable url if shareUrl is defined', () => {
          const url = PageConfig.getUrl({
            workspace: PageConfig.defaultWorkspace,
            treePath: path,
            toShare: true
          });

          expect(url).toEqual(`${shareUrl}/lab/tree${path}`);
        });
      });
    });
  });

  describe('compareVersions', () => {
    it('should correctly order versions', () => {
      expect(compareVersions([3, 99, 0], [4, 0, 0])).toBeLessThan(0);
      expect(compareVersions([4, 0, 0], [4, 0, 0])).toBe(0);
      expect(compareVersions([5, 10, 1], [5, 9, 99])).toBeGreaterThan(0);
    });
  });
});

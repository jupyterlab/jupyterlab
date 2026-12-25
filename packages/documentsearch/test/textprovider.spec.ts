// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { TextSearchEngine } from '@jupyterlab/documentsearch';
import { limitExec } from './utils';

describe('documentsearch/textprovider', () => {
  describe('TextSearchEngine', () => {
    describe('#search()', () => {
      it.each([
        [/\b/g, []],
        [/(?=bar)/g, []],
        [/\b|o+/g, [{ text: 'oo', position: 1 }]]
      ])('should skip the empty matches of %s', async (query, expected) => {
        const matches = await TextSearchEngine.search(
          limitExec(query),
          'foo bar'
        );
        expect(matches).toEqual(expected);
      });
    });
  });
});

// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import { mergeJSON } from '../src/merge';

describe('@jupyterlab/lsp', () => {
  describe('mergeJSON()', () => {
    it('should merge nested objects key by key', () => {
      const merged = mergeJSON({ a: { b: 1, c: 2 } }, { a: { c: 3, d: 4 } });
      expect(merged).toEqual({ a: { b: 1, c: 3, d: 4 } });
    });

    it('should merge arrays index by index', () => {
      const merged = mergeJSON({ kinds: ['a', 'b', 'c'] }, { kinds: ['d'] });
      expect(merged).toEqual({ kinds: ['d', 'b', 'c'] });
    });

    it('should not replace a value with undefined', () => {
      const merged = mergeJSON({ a: 1 }, { a: undefined });
      expect(merged.a).toBe(1);
    });

    it('should not change the prototype', () => {
      const merged = mergeJSON({}, JSON.parse('{"__proto__": {"x": 1}}'));
      expect(Object.getPrototypeOf(merged)).toBe(Object.prototype);
    });
  });
});

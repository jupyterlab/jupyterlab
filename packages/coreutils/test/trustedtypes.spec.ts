// Copyright (c) Jupyter Development Team.
// Distributed under the terms of the Modified BSD License.

import type { TrustedTypes as TrustedTypesNamespace } from '@jupyterlab/coreutils';

/**
 * A value made by the fake factory, like the browser's `TrustedHTML`.
 */
class FakeTrustedValue {
  constructor(readonly value: string) {}
  toString(): string {
    return this.value;
  }
}

/**
 * Install a fake `window.trustedTypes` that refuses the given names.
 */
function stubFactory(refused: string[] = []) {
  const createPolicy = jest.fn(
    (name: string, rules: TrustedTypesNamespace.IPolicyRules) => {
      if (refused.includes(name)) {
        throw new TypeError(`Policy "${name}" disallowed.`);
      }
      return {
        name,
        createHTML: (input: string, ...args: unknown[]) =>
          new FakeTrustedValue(rules.createHTML!(input, ...args) ?? ''),
        createScript: (input: string, ...args: unknown[]) =>
          new FakeTrustedValue(rules.createScript!(input, ...args) ?? ''),
        createScriptURL: (input: string, ...args: unknown[]) =>
          new FakeTrustedValue(rules.createScriptURL!(input, ...args) ?? '')
      };
    }
  );
  Object.assign(window, { trustedTypes: { createPolicy } });
  return createPolicy;
}

describe('@jupyterlab/coreutils', () => {
  describe('TrustedTypes', () => {
    let TrustedTypes: typeof TrustedTypesNamespace;

    beforeEach(() => {
      // Policies are cached by the module, so each test loads a fresh copy.
      jest.isolateModules(() => {
        TrustedTypes = require('@jupyterlab/coreutils').TrustedTypes;
      });
    });

    afterEach(() => {
      jest.restoreAllMocks();
      Reflect.deleteProperty(window, 'trustedTypes');
    });

    describe('.createPolicy()', () => {
      it('should return a policy that makes plain strings without Trusted Types', () => {
        const policy = TrustedTypes.createPolicy('test', {
          createHTML: input => `<b>${input}</b>`
        });
        expect(policy.name).toBe('test');
        expect(policy.createHTML('x')).toBe('<b>x</b>');
        expect('trustedTypes' in window).toBe(false);
      });

      it('should pass extra arguments to the rule', () => {
        const rule = jest.fn((input: string) => input);
        const policy = TrustedTypes.createPolicy('test', { createHTML: rule });
        policy.createHTML('x', 1, 'two');
        expect(rule).toHaveBeenCalledWith('x', 1, 'two');
      });

      it('should return an empty string when a rule returns null', () => {
        const policy = TrustedTypes.createPolicy('test', {
          createHTML: () => null,
          createScript: () => undefined
        });
        expect(policy.createHTML('x')).toBe('');
        expect(policy.createScript('x')).toBe('');
      });

      it('should throw a TypeError when the rule is missing', () => {
        const policy = TrustedTypes.createPolicy('test', {
          createHTML: input => input
        });
        expect(() => policy.createScript('x')).toThrow(TypeError);
        expect(() => policy.createScriptURL('x')).toThrow(TypeError);
      });

      it('should rethrow the error of a rule', () => {
        const error = new Error('rejected');
        const policy = TrustedTypes.createPolicy('test', {
          createHTML: () => {
            throw error;
          }
        });
        expect(() => policy.createHTML('x')).toThrow(error);
      });

      it('should return the same policy and ignore later rules', () => {
        const first = TrustedTypes.createPolicy('test', {
          createHTML: () => 'first'
        });
        const second = TrustedTypes.createPolicy('test', {
          createHTML: () => 'second'
        });
        expect(second).toBe(first);
        expect(second.createHTML('x')).toBe('first');
      });

      it('should create each name once with the browser factory', () => {
        const factory = stubFactory();
        const rules = { createHTML: (input: string) => input };
        const first = TrustedTypes.createPolicy('test', rules);
        const second = TrustedTypes.createPolicy('test', rules);
        expect(second).toBe(first);
        expect(factory).toHaveBeenCalledTimes(1);
        expect(factory).toHaveBeenCalledWith('test', rules);
        expect(first.createHTML('x')).toBeInstanceOf(FakeTrustedValue);
      });

      it('should warn once and run the rules when the browser refuses the name', () => {
        const factory = stubFactory(['refused']);
        const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
        const rules = { createHTML: (input: string) => `<b>${input}</b>` };
        const policy = TrustedTypes.createPolicy('refused', rules);
        expect(TrustedTypes.createPolicy('refused', rules)).toBe(policy);
        expect(policy.createHTML('x')).toBe('<b>x</b>');
        expect(warn).toHaveBeenCalledTimes(1);
        expect(factory).toHaveBeenCalledTimes(1);
      });

      it('should throw for the default policy', () => {
        const factory = stubFactory();
        expect(() =>
          TrustedTypes.createPolicy('default', { createHTML: input => input })
        ).toThrow();
        expect(factory).not.toHaveBeenCalled();
      });

      it('should throw for the sanitizer policy', () => {
        expect(() =>
          TrustedTypes.createPolicy(TrustedTypes.SANITIZER_POLICY_NAME, {
            createHTML: input => input
          })
        ).toThrow();
      });
    });

    describe('.setInnerHTML()', () => {
      it('should assign the given value to innerHTML', () => {
        stubFactory();
        const html = TrustedTypes.createPolicy('test', {
          createHTML: input => input
        }).createHTML('<b>x</b>');
        const setter = jest.spyOn(Element.prototype, 'innerHTML', 'set');
        const div = document.createElement('div');
        TrustedTypes.setInnerHTML(div, html);
        expect(setter.mock.calls[0][0]).toBe(html);
        expect(div.innerHTML).toBe('<b>x</b>');
      });
    });

    describe('.setScriptSrc()', () => {
      it('should assign the given value to src', () => {
        stubFactory();
        const url = TrustedTypes.createPolicy('test', {
          createScriptURL: input => input
        }).createScriptURL('https://example.com/a.js');
        const setter = jest.spyOn(HTMLScriptElement.prototype, 'src', 'set');
        const script = document.createElement('script');
        TrustedTypes.setScriptSrc(script, url);
        expect(setter.mock.calls[0][0]).toBe(url);
        expect(script.src).toBe('https://example.com/a.js');
      });
    });

    describe('.setScriptText()', () => {
      it('should assign the given value to textContent', () => {
        stubFactory();
        const code = TrustedTypes.createPolicy('test', {
          createScript: input => input
        }).createScript('1 + 1');
        const setter = jest.spyOn(Node.prototype, 'textContent', 'set');
        const script = document.createElement('script');
        TrustedTypes.setScriptText(script, code);
        expect(setter.mock.calls[0][0]).toBe(code);
        expect(script.textContent).toBe('1 + 1');
      });
    });

    describe('.parseFromString()', () => {
      it('should pass the given value to DOMParser', () => {
        stubFactory();
        const html = TrustedTypes.createPolicy('test', {
          createHTML: input => input
        }).createHTML('<b>x</b>');
        const parse = jest.spyOn(DOMParser.prototype, 'parseFromString');
        const doc = TrustedTypes.parseFromString(html, 'text/html');
        expect(parse.mock.calls[0][0]).toBe(html);
        expect(parse.mock.calls[0][1]).toBe('text/html');
        expect(doc.body.innerHTML).toBe('<b>x</b>');
      });
    });

    describe('.sanitizeToTrustedHTML()', () => {
      it('should call the sanitizer once with the options', () => {
        const sanitizer = { sanitize: jest.fn(() => 'clean') };
        const options = { allowedTags: ['b'] };
        const html = TrustedTypes.sanitizeToTrustedHTML(
          'dirty',
          sanitizer,
          options
        );
        expect(sanitizer.sanitize).toHaveBeenCalledTimes(1);
        expect(sanitizer.sanitize).toHaveBeenCalledWith('dirty', options);
        expect(html).toBe('clean');
      });

      it('should use the sanitizer given to each call', () => {
        const first = { sanitize: jest.fn(() => 'first') };
        const second = { sanitize: jest.fn(() => 'second') };
        TrustedTypes.sanitizeToTrustedHTML('dirty', first);
        expect(TrustedTypes.sanitizeToTrustedHTML('dirty', second)).toBe(
          'second'
        );
        expect(first.sanitize).toHaveBeenCalledTimes(1);
      });

      it('should create the sanitizer policy with the browser factory', () => {
        const factory = stubFactory();
        const sanitizer = { sanitize: () => 'clean' };
        const html = TrustedTypes.sanitizeToTrustedHTML('dirty', sanitizer);
        TrustedTypes.sanitizeToTrustedHTML('dirty', sanitizer);
        expect(html).toEqual(new FakeTrustedValue('clean'));
        expect(factory).toHaveBeenCalledTimes(1);
        expect(factory.mock.calls[0][0]).toBe('jupyterlab-sanitizer');
      });

      it('should still sanitize when the browser refuses the sanitizer policy', () => {
        stubFactory(['jupyterlab-sanitizer']);
        jest.spyOn(console, 'warn').mockImplementation(() => {});
        const sanitizer = { sanitize: jest.fn(() => 'clean') };
        expect(TrustedTypes.sanitizeToTrustedHTML('dirty', sanitizer)).toBe(
          'clean'
        );
        expect(sanitizer.sanitize).toHaveBeenCalledTimes(1);
      });
    });
  });
});

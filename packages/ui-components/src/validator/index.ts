/*
 * Copied from `@rjsf/validator-cfworker` 6.11.1 (`src/index.ts`) and ported to
 * rjsf 5. See `third-party/validator-cfworker/LICENSE` in this package.
 */

import type { ValidatorType } from '@rjsf/utils';

import customizeValidator from './customizeValidator';

export { customizeValidator };
export { default as CFWorkerValidator } from './validator';
export type * from './types';

/**
 * The validator for rjsf forms. It uses JSON Schema draft 7, like
 * `@rjsf/validator-ajv8`, without compiling code with `new Function`.
 */
export const formValidator: ValidatorType = customizeValidator({ draft: '7' });

/*
 * Copied from `@rjsf/validator-cfworker` 6.11.1 (`src/customizeValidator.ts`)
 * and ported to rjsf 5. See `third-party/validator-cfworker/LICENSE` in this
 * package.
 */

import type {
  FormContextType,
  RJSFSchema,
  StrictRJSFSchema
} from '@rjsf/utils';

import type { ICustomValidatorOptionsType } from './types';
import CFWorkerValidator from './validator';

/** Creates a customized cfworker-backed `ValidatorType` implementation. */
export default function customizeValidator<
  T = unknown,
  S extends StrictRJSFSchema = RJSFSchema,
  F extends FormContextType = FormContextType
>(options: ICustomValidatorOptionsType = {}) {
  return new CFWorkerValidator<T, S, F>(options);
}

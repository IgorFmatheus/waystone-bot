import { UserError } from '../../common/errors.js';

export class UnsupportedError extends UserError {
  override name = 'UnsupportedError';
}

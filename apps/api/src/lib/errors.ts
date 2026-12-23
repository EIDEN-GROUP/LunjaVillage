/** Application error with a stable machine-readable code and HTTP status. */
export class AppError extends Error {
  readonly code: string;
  readonly statusCode: number;
  readonly details?: unknown;

  constructor(code: string, message: string, statusCode = 400, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.code = code;
    this.statusCode = statusCode;
    this.details = details;
  }
}

export const Errors = {
  validation: (details?: unknown, message = 'The request contains invalid or missing fields') =>
    new AppError('VALIDATION_ERROR', message, 422, details),
  badRequest: (message: string, details?: unknown, code = 'BAD_REQUEST') => new AppError(code, message, 400, details),
  unauthorized: (message = 'Authentication required') => new AppError('UNAUTHORIZED', message, 401),
  forbidden: (message = 'You do not have permission to perform this action', details?: unknown) =>
    new AppError('FORBIDDEN', message, 403, details),
  notFound: (what = 'Resource') => new AppError('NOT_FOUND', `${what} was not found`, 404),
  conflict: (code: string, message: string, details?: unknown) => new AppError(code, message, 409, details),
  soldOut: (message = 'This accommodation is no longer available for the selected dates') =>
    new AppError('SOLD_OUT', message, 409),
  restriction: (reason: string, message: string, details?: Record<string, unknown>) =>
    new AppError('RESTRICTION_FAILED', message, 409, { reason, ...details }),
  invalidTransition: (from: string, to: string) =>
    new AppError('INVALID_TRANSITION', `A reservation in status "${from}" cannot move to "${to}"`, 409, { from, to }),
  notCancellable: (message: string, details?: Record<string, unknown>) =>
    new AppError('NOT_CANCELLABLE', message, 409, details),
  holdExpired: () => new AppError('HOLD_EXPIRED', 'This hold has expired. Please search again for current availability.', 410),
  promoInvalid: (message = 'This promotion code is not valid for the selected stay') => new AppError('PROMO_INVALID', message, 422),
  invalidCredentials: () => new AppError('INVALID_CREDENTIALS', 'Incorrect email or password', 401),
  accountLocked: (until: string) =>
    new AppError('ACCOUNT_LOCKED', 'Too many failed attempts. The account is temporarily locked.', 423, { lockedUntil: until }),
  accountDisabled: () => new AppError('ACCOUNT_DISABLED', 'This account has been disabled. Contact an administrator.', 403),
  invalidCode: () => new AppError('INVALID_CODE', 'The verification code is not valid or has expired', 401),
  mfaRequired: () => new AppError('MFA_REQUIRED', 'Multi-factor authentication is required', 401),
  internal: (message = 'An unexpected error occurred') => new AppError('INTERNAL_ERROR', message, 500),
} as const;

export function isAppError(err: unknown): err is AppError {
  return err instanceof AppError;
}

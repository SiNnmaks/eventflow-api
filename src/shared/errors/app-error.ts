export class AppError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number,
    public readonly code: string,
  ) {
    super(message);
    this.name = 'AppError';
  }

  static badRequest(message: string, code = 'VALIDATION_ERROR') {
    return new AppError(message, 400, code);
  }

  static notFound(message: string, code = 'ENTITY_NOT_FOUND') {
    return new AppError(message, 404, code);
  }

  static conflict(message: string, code = 'VENUE_SLOT_CONFLICT') {
    return new AppError(message, 409, code);
  }

  static unprocessable(message: string, code: string) {
    return new AppError(message, 422, code);
  }

  static unavailable(message: string, code = 'DATABASE_UNAVAILABLE') {
    return new AppError(message, 503, code);
  }
}

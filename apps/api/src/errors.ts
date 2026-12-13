export class ApiError extends Error {
  constructor(
    public readonly code: string,
    public readonly status: number,
    message = code,
    public readonly reasonCode?: string,
  ) {
    super(message);
  }
}

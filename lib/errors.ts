/** An error whose message is safe and useful to show to the person. */
export class AppError extends Error { constructor(message: string, public status = 400, public fields?: Record<string, string>) { super(message); } }
export const notFound = (what = 'Record') => new AppError(`${what} was not found, or you do not have access to it.`, 404);

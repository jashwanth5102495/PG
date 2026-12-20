import { Request, Response, NextFunction } from 'express';
import { ZodSchema } from 'zod';

export function validate(schema: ZodSchema, source: 'body' | 'query' | 'params' = 'body') {
  return (req: Request, res: Response, next: NextFunction) => {
    const result = schema.safeParse((req as any)[source]);
    if (!result.success) {
      return res.status(400).json({ success: false, message: 'Validation failed', errors: result.error.flatten() });
    }
    (req as any)[source] = result.data;
    next();
  };
}
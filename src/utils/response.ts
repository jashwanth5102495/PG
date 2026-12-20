import { Response } from 'express';

export function ok(res: Response, data: any = null, message = 'OK') {
  res.status(200).json({ success: true, message, data });
}
export function created(res: Response, data: any = null, message = 'Created') {
  res.status(201).json({ success: true, message, data });
}
export function fail(res: Response, status: number, message: string, code?: string) {
  res.status(status).json({ success: false, message, code });
}
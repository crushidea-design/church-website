import { initializeFirebaseAdmin, jsonResponse, requireAdmin } from '../../netlify/functions/_shared/firebase-admin.mjs';
import { getAutomationStatus } from './automation-status.js';

export const config = { path: '/api/admin/automation-status' };

function respond(data: unknown, status = 200) {
  const response = jsonResponse(data, status);
  response.headers.set('Cache-Control', 'no-store');
  return response;
}

export default async function adminAutomationStatus(req: Request) {
  if (req.method !== 'GET') return respond({ code: 'METHOD_NOT_ALLOWED' }, 405);
  if (!req.headers.get('authorization')?.startsWith('Bearer ')) return respond({ code: 'AUTH_REQUIRED' }, 401);
  try {
    if (!initializeFirebaseAdmin()) return respond({ code: 'STORAGE_NOT_CONFIGURED' }, 503);
    let access;
    try {
      access = await requireAdmin(req);
    } catch {
      return respond({ code: 'AUTH_REQUIRED' }, 401);
    }
    if ('response' in access) {
      access.response.headers.set('Cache-Control', 'no-store');
      return access.response;
    }
    return respond(await getAutomationStatus());
  } catch {
    return respond({ code: 'STATUS_UNAVAILABLE' }, 503);
  }
}

import { NextRequest, NextResponse } from 'next/server';
import { checkCsrf } from '@/core/lib/csrf';
import {
  LEGACY_TOKEN_COOKIE,
  LOGGED_IN_COOKIE,
  expireCookie,
  tokenCookieName,
} from '@/core/lib/auth-cookie';

export async function POST(request: NextRequest) {
  const csrfError = checkCsrf(request);
  if (csrfError) return csrfError;

  const response = NextResponse.json({ success: true });
  expireCookie(response.cookies, tokenCookieName());
  // A session from before the `__Host-` prefix, if this browser still has one.
  expireCookie(response.cookies, LEGACY_TOKEN_COOKIE);
  response.cookies.delete(LOGGED_IN_COOKIE);
  return response;
}

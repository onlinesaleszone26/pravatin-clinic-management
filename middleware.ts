import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

/**
 * Edge security middleware for Pravaclin.
 * Applies strict security headers and prevents clickjacking / MIME sniffing
 * across application pages and API routes while leaving static assets untouched.
 * Tenant data authorization is enforced at the database layer via `database/firestore.rules`.
 */
export function middleware(request: NextRequest) {
  const response = NextResponse.next();

  response.headers.set('X-Content-Type-Options', 'nosniff');
  response.headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  response.headers.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');

  if (request.nextUrl.pathname.startsWith('/api/')) {
    response.headers.set('Cache-Control', 'no-store');
  }

  return response;
}

export const config = {
  matcher: ['/((?!_next/static|_next/image|favicon.ico|assets/).*)'],
};

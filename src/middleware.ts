import { NextResponse, type NextRequest } from 'next/server';
import { isDemoMode } from '@/features/demo-mode/config';
import { DEMO_VISITOR_COOKIE_NAME, getOrCreateSignedVisitor } from '@/features/demo-mode/visitor';

// Server components cannot set cookies, so the demo visitor identity is issued here
// before management pages render. API routes still issue it themselves.
export const config = {
  runtime: 'nodejs',
  matcher: ['/', '/new', '/surveys/:path*', '/editor/:path*']
};

export async function middleware(request: NextRequest) {
  if (!isDemoMode()) {
    return NextResponse.next();
  }

  const visitor = await getOrCreateSignedVisitor(request);

  if (!visitor.setCookie) {
    return NextResponse.next();
  }

  request.cookies.set(DEMO_VISITOR_COOKIE_NAME, visitor.cookieValue);
  const response = NextResponse.next({ request: { headers: request.headers } });
  response.headers.append('Set-Cookie', visitor.setCookie);

  return response;
}

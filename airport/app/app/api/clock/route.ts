import { errorResponse, getClock } from '@/lib/airport';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    return Response.json(await getClock());
  } catch (e) {
    return errorResponse(e, 'clock');
  }
}

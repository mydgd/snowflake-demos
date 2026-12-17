import { errorResponse, n } from '@/lib/api';
import { DS } from '@/lib/constants';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const { rows } = await snowflake.query<Record<string, unknown>>(
      `select brand, model_name, fuel, segment, is_borusan_brand, launch_year
       from ${DS}.APP_MODEL_OPTIONS order by is_borusan_brand desc, brand, model_name, fuel`,
    );
    return Response.json(
      rows.map((r) => ({
        brand: String(r.BRAND),
        model: String(r.MODEL_NAME),
        fuel: String(r.FUEL),
        segment: String(r.SEGMENT),
        isBorusan: r.IS_BORUSAN_BRAND === true || r.IS_BORUSAN_BRAND === 'true',
        launchYear: n(r.LAUNCH_YEAR),
      })),
    );
  } catch (e) {
    return errorResponse('models', e);
  }
}

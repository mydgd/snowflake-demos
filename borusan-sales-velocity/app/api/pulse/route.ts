import { errorResponse, n } from '@/lib/api';
import { DS } from '@/lib/constants';
import { snowflake } from '@/lib/snowflake';

export const dynamic = 'force-dynamic';

type Row = Record<string, unknown>;

export async function GET() {
  try {
    const [kpi, median, monthly, calendar, brands] = await Promise.all([
      snowflake.query<Row>(`
        select grp, sum(listings) listings, sum(sales) sales, sum(sold_7d) sold_7d, sum(labelled_7d) labelled_7d
        from ${DS}.APP_MONTHLY where month >= '2026-01-01' group by grp`),
      snowflake.query<Row>(`
        select median(iff(is_sold = 1, sale_day, null)) median_days
        from ${DS}.VEHICLE_MASTER where listing_date >= '2026-01-01'`),
      snowflake.query<Row>(`
        select month,
          sum(sales) sales, max(real_new_car_units) real_units,
          sum(iff(grp = 'BORUSAN', sold_7d, 0)) / nullif(sum(iff(grp = 'BORUSAN', labelled_7d, 0)), 0) rate_borusan,
          sum(iff(grp = 'MARKET', sold_7d, 0)) / nullif(sum(iff(grp = 'MARKET', labelled_7d, 0)), 0) rate_market
        from ${DS}.APP_MONTHLY where month < '2026-12-01' group by month order by month`),
      snowflake.query<Row>(`select period, listings, sold_7d_rate from ${DS}.APP_CALENDAR_EFFECT where yr = 2025`),
      snowflake.query<Row>(`
        select brand, is_borusan, listings, sold_7d_rate, median_days_to_sale, avg_pred_sold_7d
        from ${DS}.APP_BRAND where yr = 2026
        qualify row_number() over (order by listings desc) <= 12 or is_borusan
        order by listings desc`),
    ]);

    const g = (name: string) => kpi.rows.find((r) => r.GRP === name) ?? {};
    const tot = (k: string) => kpi.rows.reduce((s, r) => s + (n(r[k]) ?? 0), 0);
    const rate = (r: Row) => (n(r.SOLD_7D) ?? 0) / Math.max(n(r.LABELLED_7D) ?? 1, 1);
    const listings = tot('LISTINGS');
    const predW = brands.rows.reduce((s, r) => s + (n(r.AVG_PRED_SOLD_7D) ?? 0) * (n(r.LISTINGS) ?? 0), 0);
    const predN = brands.rows.reduce((s, r) => s + (n(r.LISTINGS) ?? 0), 0);

    return Response.json({
      kpi: {
        listings,
        sellThrough: tot('SALES') / Math.max(listings, 1),
        rate7: tot('SOLD_7D') / Math.max(tot('LABELLED_7D'), 1),
        rate7Borusan: rate(g('BORUSAN')),
        rate7Market: rate(g('MARKET')),
        medianDays: n(median.rows[0]?.MEDIAN_DAYS),
        avgPred: predN ? predW / predN : null,
      },
      monthly: monthly.rows.map((r) => ({
        month: String(r.MONTH),
        sales: n(r.SALES),
        realUnits: n(r.REAL_UNITS),
        rateBorusan: n(r.RATE_BORUSAN),
        rateMarket: n(r.RATE_MARKET),
      })),
      calendar: calendar.rows.map((r) => ({ period: String(r.PERIOD), listings: n(r.LISTINGS), rate: n(r.SOLD_7D_RATE) })),
      brands: brands.rows.map((r) => ({
        brand: String(r.BRAND),
        isBorusan: r.IS_BORUSAN === true || r.IS_BORUSAN === 'true',
        listings: n(r.LISTINGS),
        rate7: n(r.SOLD_7D_RATE),
        medianDays: n(r.MEDIAN_DAYS_TO_SALE),
      })),
    });
  } catch (e) {
    return errorResponse('pulse', e);
  }
}

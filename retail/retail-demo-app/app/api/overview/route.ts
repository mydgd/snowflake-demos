/** Command Center history: 30-day KPIs vs prior 30 days, revenue trend, store constellation, stock health. */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const [kpis, trend, stores, stock, asOf] = await Promise.all([
      rows(`WITH m AS (SELECT MAX(date_day) d FROM DEMO.RETAIL.DAILY_SALES)
        SELECT
          SUM(IFF(date_day > DATEADD(day,-30,m.d), revenue, 0)) rev,
          SUM(IFF(date_day <= DATEADD(day,-30,m.d), revenue, 0)) rev_prev,
          SUM(IFF(date_day > DATEADD(day,-30,m.d), gross_margin, 0)) gm,
          SUM(IFF(date_day <= DATEADD(day,-30,m.d), gross_margin, 0)) gm_prev,
          SUM(IFF(date_day > DATEADD(day,-30,m.d), units_sold, 0)) units,
          SUM(IFF(date_day <= DATEADD(day,-30,m.d), units_sold, 0)) units_prev
        FROM DEMO.RETAIL.DAILY_SALES, m WHERE date_day > DATEADD(day,-60,m.d)`),
      rows(`WITH m AS (SELECT MAX(date_day) d FROM DEMO.RETAIL.DAILY_SALES),
        cur AS (SELECT date_day, SUM(revenue) rev FROM DEMO.RETAIL.DAILY_SALES, m WHERE date_day > DATEADD(day,-120,m.d) GROUP BY 1),
        ly AS (SELECT DATEADD(year,1,date_day) date_day, SUM(revenue) rev FROM DEMO.RETAIL.DAILY_SALES, m
               WHERE date_day > DATEADD(day,-485,m.d) AND date_day <= DATEADD(day,-365,m.d) GROUP BY 1)
        SELECT TO_CHAR(cur.date_day,'YYYY-MM-DD') d, cur.rev, ly.rev rev_ly, c.holiday
        FROM cur LEFT JOIN ly ON ly.date_day = cur.date_day LEFT JOIN DEMO.RETAIL.CALENDAR c ON c.date_day = cur.date_day
        ORDER BY 1`),
      rows(`WITH m AS (SELECT MAX(date_day) d FROM DEMO.RETAIL.DAILY_SALES)
        SELECT s.store_id, s.city, s.state, s.region, s.store_format, s.lat, s.lon,
          SUM(IFF(date_day > DATEADD(day,-30,m.d), revenue, 0)) rev,
          DIV0(SUM(IFF(date_day > DATEADD(day,-30,m.d), revenue, 0)), SUM(IFF(date_day <= DATEADD(day,-30,m.d), revenue, 0))) - 1 growth
        FROM DEMO.RETAIL.DAILY_SALES ds JOIN DEMO.RETAIL.STORES s ON s.store_id = ds.store_id CROSS JOIN m
        WHERE date_day > DATEADD(day,-60,m.d) GROUP BY 1,2,3,4,5,6,7 ORDER BY rev DESC`),
      rows(`SELECT COUNT_IF(stock_status='Out of Stock') oos, COUNT_IF(stock_status IN ('Critical','Reorder')) low,
              COUNT_IF(stock_status='Overstock') overstock, COUNT(*) total, SUM(revenue_at_risk) at_risk, SUM(inventory_value) inv_value
            FROM DEMO.RETAIL.V_INVENTORY_STATUS`),
      rows(`SELECT TO_CHAR(MAX(date_day),'YYYY-MM-DD') d FROM DEMO.RETAIL.DAILY_SALES`),
    ]);
    return Response.json({ kpis: kpis[0], trend, stores, stock: stock[0], asOf: asOf[0]?.d });
  } catch (e) {
    return errorResponse(e, 'overview');
  }
}

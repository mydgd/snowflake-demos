/**
 * Sales analytics, filterable by region and category (validated against an allow-list, then bound).
 * GET /api/sales?region=West&category=Toys&days=90
 */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const REGIONS = ['Northeast', 'Midwest', 'South', 'West'];
const CATEGORIES = ['Grocery', 'Beverages', 'Electronics', 'Apparel', 'Home', 'Health & Beauty', 'Sports & Outdoors', 'Toys'];

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const region = REGIONS.includes(url.searchParams.get('region') ?? '') ? url.searchParams.get('region')! : 'ALL';
    const category = CATEGORIES.includes(url.searchParams.get('category') ?? '') ? url.searchParams.get('category')! : 'ALL';
    const days = [30, 90, 365].includes(Number(url.searchParams.get('days'))) ? Number(url.searchParams.get('days')) : 90;
    const f = `(? = 'ALL' OR region = ?) AND (? = 'ALL' OR category = ?)`;
    const fb = [region, region, category, category];
    const win = `date_day > DATEADD(day, -${days}, (SELECT MAX(date_day) FROM DEMO.RETAIL.DAILY_SALES))`;

    const [kpi, monthly, cats, topSkus, promo, storesTbl, heat, brands] = await Promise.all([
      rows(`SELECT SUM(revenue) rev, SUM(gross_margin) gm, SUM(units_sold) units, DIV0(SUM(revenue),SUM(units_sold)) asp,
              DIV0(SUM(IFF(on_promo,revenue,0)),SUM(revenue)) promo_share
            FROM DEMO.RETAIL.V_SALES_ENRICHED WHERE ${win} AND ${f}`, fb),
      rows(`SELECT YEAR(date_day) yr, MONTH(date_day) mon, SUM(revenue) rev FROM DEMO.RETAIL.V_SALES_ENRICHED
            WHERE ${f} AND date_day < DATE_TRUNC('month',(SELECT MAX(date_day) FROM DEMO.RETAIL.DAILY_SALES))
            GROUP BY 1,2 ORDER BY 1,2`, fb),
      rows(`SELECT category, SUM(revenue) rev, SUM(gross_margin) gm, DIV0(SUM(gross_margin),SUM(revenue)) gm_pct
            FROM DEMO.RETAIL.V_SALES_ENRICHED WHERE ${win} AND ${f} GROUP BY 1 ORDER BY rev DESC`, fb),
      rows(`SELECT sku, product_name, category, brand, SUM(revenue) rev, SUM(units_sold) units, DIV0(SUM(gross_margin),SUM(revenue)) gm_pct
            FROM DEMO.RETAIL.V_SALES_ENRICHED WHERE ${win} AND ${f} GROUP BY 1,2,3,4 ORDER BY rev DESC LIMIT 10`, fb),
      rows(`SELECT category,
              DIV0(AVG(IFF(on_promo,units_sold,NULL)), AVG(IFF(NOT on_promo AND holiday IS NULL,units_sold,NULL))) - 1 lift,
              AVG(IFF(on_promo,discount_pct,NULL)) avg_discount
            FROM DEMO.RETAIL.V_SALES_ENRICHED WHERE ${f} AND date_day > DATEADD(day,-365,(SELECT MAX(date_day) FROM DEMO.RETAIL.DAILY_SALES))
            GROUP BY 1 ORDER BY lift DESC`, fb),
      rows(`SELECT store_name, city, region, store_format, SUM(revenue) rev, DIV0(SUM(gross_margin),SUM(revenue)) gm_pct, SUM(units_sold) units
            FROM DEMO.RETAIL.V_SALES_ENRICHED WHERE ${win} AND ${f} GROUP BY 1,2,3,4 ORDER BY rev DESC`, fb),
      rows(`SELECT c.dow, f.hr, AVG(f.visitors) visitors, AVG(f.conversion_rate) conv
            FROM DEMO.RETAIL.STORE_FOOTFALL f JOIN DEMO.RETAIL.CALENDAR c ON c.date_day=f.date_day JOIN DEMO.RETAIL.STORES s ON s.store_id=f.store_id
            WHERE (? = 'ALL' OR s.region = ?) AND f.date_day > DATEADD(day,-${days},CURRENT_DATE()) GROUP BY 1,2 ORDER BY 1,2`, [region, region]),
      rows(`SELECT brand, SUM(revenue) rev FROM DEMO.RETAIL.V_SALES_ENRICHED WHERE ${win} AND ${f} GROUP BY 1 ORDER BY 2 DESC`, fb),
    ]);
    return Response.json({ filters: { region, category, days }, kpi: kpi[0], monthly, cats, topSkus, promo, stores: storesTbl, heat, brands });
  } catch (e) {
    return errorResponse(e, 'sales');
  }
}

/**
 * Forecast Lab inputs: actual vs ML forecast (with interval), unit economics, stock position,
 * backtest accuracy and feature importance for a region × category slice.
 * The what-if simulation itself runs in the browser on top of these numbers.
 */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const REGIONS = ['Northeast', 'Midwest', 'South', 'West'];
const CATEGORIES = ['Grocery', 'Beverages', 'Electronics', 'Apparel', 'Home', 'Health & Beauty', 'Sports & Outdoors', 'Toys'];

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const region = REGIONS.includes(url.searchParams.get('region') ?? '') ? url.searchParams.get('region')! : 'ALL';
    const category = CATEGORIES.includes(url.searchParams.get('category') ?? '') ? url.searchParams.get('category')! : 'Electronics';
    const sf = `(? = 'ALL' OR SPLIT_PART(series,' | ',1) = ?) AND SPLIT_PART(series,' | ',2) = ?`;
    const sb = [region, region, category];

    const [history, forecast, econ, stock, accuracy, importance] = await Promise.all([
      rows(`SELECT TO_CHAR(ts::DATE,'YYYY-MM-DD') d, SUM(units) units FROM DEMO.RETAIL.FCST_TRAIN
            WHERE ${sf} AND ts > DATEADD(day,-120,CURRENT_DATE()) GROUP BY 1 ORDER BY 1`, sb),
      rows(`SELECT TO_CHAR(forecast_date,'YYYY-MM-DD') d, SUM(forecast_units) units, SUM(lower_bound) lo, SUM(upper_bound) hi,
              MAX(IFF(c.holiday IS NOT NULL, c.holiday, NULL)) holiday
            FROM DEMO.RETAIL.FORECAST_RESULTS f LEFT JOIN DEMO.RETAIL.CALENDAR c ON c.date_day = f.forecast_date
            WHERE (? = 'ALL' OR region = ?) AND category = ? GROUP BY 1 ORDER BY 1`, sb),
      rows(`SELECT AVG(unit_price) price, AVG(unit_cost) cost, AVG(price_elasticity) elasticity, AVG(lead_time_days) lead_time
            FROM DEMO.RETAIL.PRODUCTS WHERE category = ?`, [category]),
      rows(`SELECT SUM(on_hand_units) on_hand, SUM(on_order_units) on_order, SUM(safety_stock) safety, SUM(avg_daily_units) avg_daily
            FROM DEMO.RETAIL.V_INVENTORY_STATUS WHERE (? = 'ALL' OR region = ?) AND category = ?`, sb),
      rows(`SELECT ROUND(100*SUM(ABS(forecast-actual))/NULLIF(SUM(actual),0),1) wape, COUNT(DISTINCT ts) days
            FROM DEMO.RETAIL.FORECAST_BACKTEST WHERE ${sf}`, sb),
      rows(`SELECT feature_name, AVG(score) score FROM DEMO.RETAIL.FORECAST_FEATURE_IMPORTANCE
            WHERE ${sf} GROUP BY 1 ORDER BY 2 DESC LIMIT 8`, sb),
    ]);
    return Response.json({ region, category, history, forecast, econ: econ[0], stock: stock[0], accuracy: accuracy[0], importance });
  } catch (e) {
    return errorResponse(e, 'forecast');
  }
}

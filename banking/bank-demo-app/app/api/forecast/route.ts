/**
 * Forecast Lab inputs. Two modes:
 *   mode=atm      region × ATM location type: actual vs ML forecast of cash withdrawn, ATM cash position, CIT lead time
 *   mode=product  product category: actual vs ML forecast of transactions, unit economics (fee, ticket, rate, elasticity)
 * Plus backtest accuracy and feature importance. The what-if simulation runs in the browser on top of these numbers.
 */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const REGIONS = ['Marmara', 'Central Anatolia', 'Aegean', 'Mediterranean', 'Black Sea'];
const LOCATIONS = ['Branch Lobby', 'Drive-Through', 'Shopping Mall', 'Metro Station'];
const CATEGORIES = ['Accounts', 'Cards', 'Loans', 'Mortgages', 'Deposits', 'Investments', 'FX', 'Insurance'];

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const pick = (k: string, list: string[], d: string) => (list.includes(url.searchParams.get(k) ?? '') ? url.searchParams.get(k)! : d);
    const mode = url.searchParams.get('mode') === 'product' ? 'product' : 'atm';

    if (mode === 'atm') {
      const region = pick('region', REGIONS, 'ALL');
      const location = pick('location', LOCATIONS, 'ALL');
      const sf = `(? = 'ALL' OR SPLIT_PART(series,' | ',1) = ?) AND (? = 'ALL' OR SPLIT_PART(series,' | ',2) = ?)`;
      const sb = [region, region, location, location];
      const [history, forecast, econ, stock, accuracy, importance] = await Promise.all([
        rows(`SELECT TO_CHAR(ts::DATE,'YYYY-MM-DD') d, SUM(cash_try) units FROM DEMO.BANKING.FCST_ATM_TRAIN
              WHERE ${sf} AND ts > DATEADD(day,-120,CURRENT_DATE()) GROUP BY 1 ORDER BY 1`, sb),
        rows(`SELECT TO_CHAR(forecast_date,'YYYY-MM-DD') d, SUM(forecast_cash_try) units, SUM(lower_bound) lo, SUM(upper_bound) hi,
                MAX(c.holiday) holiday, MAX(IFF(c.is_payday,1,0)) payday
              FROM DEMO.BANKING.FORECAST_ATM_RESULTS f LEFT JOIN DEMO.BANKING.CALENDAR c ON c.date_day = f.forecast_date
              WHERE (? = 'ALL' OR region = ?) AND (? = 'ALL' OR location_type = ?) GROUP BY 1 ORDER BY 1`, sb),
        rows(`SELECT SUM(cash_capacity_try) capacity, AVG(lead_time_days) lead_time, COUNT(*) atms, MAX(c.policy_rate_pct) policy_rate
              FROM DEMO.BANKING.V_ATM_CASH_STATUS v
              CROSS JOIN (SELECT policy_rate_pct FROM DEMO.BANKING.CALENDAR WHERE date_day = CURRENT_DATE()) c
              WHERE (? = 'ALL' OR region = ?) AND (? = 'ALL' OR location_type = ?)`, sb),
        rows(`SELECT SUM(current_cash_try) on_hand, SUM(on_order_cash_try) on_order, SUM(safety_cash_try) safety, SUM(avg_daily_withdrawal_try) avg_daily
              FROM DEMO.BANKING.V_ATM_CASH_STATUS WHERE (? = 'ALL' OR region = ?) AND (? = 'ALL' OR location_type = ?)`, sb),
        rows(`SELECT ROUND(100*SUM(ABS(forecast-actual))/NULLIF(SUM(actual),0),1) wape, COUNT(DISTINCT ts) days
              FROM DEMO.BANKING.FORECAST_ATM_BACKTEST WHERE ${sf}`, sb),
        rows(`SELECT feature_name, AVG(score) score FROM DEMO.BANKING.FORECAST_FEATURE_IMPORTANCE
              WHERE model = 'ATM_CASH' AND ${sf} GROUP BY 1 ORDER BY 2 DESC LIMIT 8`, sb),
      ]);
      return Response.json({ mode, region, location, history, forecast, econ: econ[0], stock: stock[0], accuracy: accuracy[0], importance });
    }

    const category = pick('category', CATEGORIES, 'Loans');
    const [history, forecast, econ, accuracy, importance] = await Promise.all([
      rows(`SELECT TO_CHAR(ts::DATE,'YYYY-MM-DD') d, SUM(transactions) units FROM DEMO.BANKING.FCST_PRODUCT_TRAIN
            WHERE series = ? AND ts > DATEADD(day,-120,CURRENT_DATE()) GROUP BY 1 ORDER BY 1`, [category]),
      rows(`SELECT TO_CHAR(forecast_date,'YYYY-MM-DD') d, SUM(forecast_transactions) units, SUM(lower_bound) lo, SUM(upper_bound) hi,
              MAX(c.holiday) holiday, MAX(IFF(c.is_payday,1,0)) payday
            FROM DEMO.BANKING.FORECAST_PRODUCT_RESULTS f LEFT JOIN DEMO.BANKING.CALENDAR c ON c.date_day = f.forecast_date
            WHERE category = ? GROUP BY 1 ORDER BY 1`, [category]),
      rows(`WITH p AS (SELECT AVG(fee_try) fee, AVG(avg_ticket_try) ticket, AVG(interest_rate_pct) rate, AVG(rate_elasticity) elasticity
                       FROM DEMO.BANKING.PRODUCTS WHERE category = ?),
                 a AS (SELECT DIV0(SUM(new_accounts),SUM(transactions)) new_ratio, DIV0(SUM(fee_income_try),SUM(transactions)) fee_per_txn,
                              DIV0(SUM(net_interest_income_try),SUM(transactions)) nii_per_txn
                       FROM DEMO.BANKING.V_BANKING_ENRICHED WHERE category = ? AND date_day > DATEADD(day,-90,CURRENT_DATE())),
                 c AS (SELECT policy_rate_pct policy_rate FROM DEMO.BANKING.CALENDAR WHERE date_day = CURRENT_DATE())
            SELECT p.*, a.*, c.policy_rate FROM p CROSS JOIN a CROSS JOIN c`, [category, category]),
      rows(`SELECT ROUND(100*SUM(ABS(forecast-actual))/NULLIF(SUM(actual),0),1) wape, COUNT(DISTINCT ts) days
            FROM DEMO.BANKING.FORECAST_PRODUCT_BACKTEST WHERE series = ?`, [category]),
      rows(`SELECT feature_name, AVG(score) score FROM DEMO.BANKING.FORECAST_FEATURE_IMPORTANCE
            WHERE model = 'PRODUCT_DEMAND' AND series = ? GROUP BY 1 ORDER BY 2 DESC LIMIT 8`, [category]),
    ]);
    return Response.json({ mode, category, history, forecast, econ: econ[0], accuracy: accuracy[0], importance });
  } catch (e) {
    return errorResponse(e, 'forecast');
  }
}

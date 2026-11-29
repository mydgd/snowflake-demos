/**
 * Branch & product performance, filterable by region and category (validated against an allow-list, then bound).
 * GET /api/performance?region=Marmara&category=Loans&days=90
 */
import { errorResponse, rows } from '@/lib/data';

export const dynamic = 'force-dynamic';

const REGIONS = ['Marmara', 'Central Anatolia', 'Aegean', 'Mediterranean', 'Black Sea'];
const CATEGORIES = ['Accounts', 'Cards', 'Loans', 'Mortgages', 'Deposits', 'Investments', 'FX', 'Insurance'];

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const region = REGIONS.includes(url.searchParams.get('region') ?? '') ? url.searchParams.get('region')! : 'ALL';
    const category = CATEGORIES.includes(url.searchParams.get('category') ?? '') ? url.searchParams.get('category')! : 'ALL';
    const days = [30, 90, 365].includes(Number(url.searchParams.get('days'))) ? Number(url.searchParams.get('days')) : 90;
    const f = `(? = 'ALL' OR region = ?) AND (? = 'ALL' OR category = ?)`;
    const fb = [region, region, category, category];
    const win = `date_day > DATEADD(day, -${days}, (SELECT MAX(date_day) FROM DEMO.BANKING.DAILY_BANKING))`;

    const [kpi, monthly, cats, topProducts, campaign, branches, heat, rate] = await Promise.all([
      rows(`SELECT SUM(total_revenue_try) rev, SUM(fee_income_try) fees, SUM(net_interest_income_try) nii, SUM(new_accounts) accts,
              SUM(transactions) txns, SUM(txn_volume_try) volume, DIV0(SUM(IFF(on_campaign,new_accounts,0)),SUM(new_accounts)) campaign_share
            FROM DEMO.BANKING.V_BANKING_ENRICHED WHERE ${win} AND ${f}`, fb),
      rows(`SELECT YEAR(date_day) yr, MONTH(date_day) mon, SUM(total_revenue_try) rev FROM DEMO.BANKING.V_BANKING_ENRICHED
            WHERE ${f} AND date_day < DATE_TRUNC('month',(SELECT MAX(date_day) FROM DEMO.BANKING.DAILY_BANKING))
            GROUP BY 1,2 ORDER BY 1,2`, fb),
      rows(`SELECT category, SUM(total_revenue_try) rev, SUM(new_accounts) accts, SUM(fee_income_try) fees, SUM(net_interest_income_try) nii
            FROM DEMO.BANKING.V_BANKING_ENRICHED WHERE ${win} AND ${f} GROUP BY 1 ORDER BY rev DESC`, fb),
      rows(`SELECT product_code, product_name, category, target_segment, SUM(total_revenue_try) rev, SUM(new_accounts) accts, SUM(transactions) txns
            FROM DEMO.BANKING.V_BANKING_ENRICHED WHERE ${win} AND ${f} GROUP BY 1,2,3,4 ORDER BY rev DESC LIMIT 10`, fb),
      rows(`SELECT category,
              DIV0(AVG(IFF(on_campaign,transactions,NULL)), AVG(IFF(NOT on_campaign AND holiday IS NULL,transactions,NULL))) - 1 lift,
              AVG(IFF(on_campaign,campaign_uplift_pct,NULL)) avg_uplift
            FROM DEMO.BANKING.V_BANKING_ENRICHED WHERE ${f} AND date_day > DATEADD(day,-365,(SELECT MAX(date_day) FROM DEMO.BANKING.DAILY_BANKING))
            GROUP BY 1 ORDER BY lift DESC`, fb),
      rows(`SELECT branch_id, branch_name, city, region, branch_format, SUM(total_revenue_try) rev, SUM(new_accounts) accts, SUM(transactions) txns
            FROM DEMO.BANKING.V_BANKING_ENRICHED WHERE ${win} AND ${f} GROUP BY 1,2,3,4,5 ORDER BY rev DESC`, fb),
      rows(`SELECT c.dow, f.hr, AVG(f.visitors) visitors, AVG(f.avg_wait_min) wait
            FROM DEMO.BANKING.BRANCH_FOOTFALL f JOIN DEMO.BANKING.CALENDAR c ON c.date_day=f.date_day JOIN DEMO.BANKING.BRANCHES b ON b.branch_id=f.branch_id
            WHERE (? = 'ALL' OR b.region = ?) AND f.date_day > DATEADD(day,-${days},CURRENT_DATE()) GROUP BY 1,2 ORDER BY 1,2`, [region, region]),
      rows(`SELECT TO_CHAR(DATE_TRUNC('month',date_day),'YYYY-MM-DD') m, MAX(policy_rate_pct) policy_rate,
              SUM(IFF(category IN ('Loans','Mortgages'),new_accounts,0)) loans, SUM(IFF(category='Deposits',new_accounts,0)) deposits
            FROM DEMO.BANKING.V_BANKING_ENRICHED WHERE (? = 'ALL' OR region = ?)
              AND date_day < DATE_TRUNC('month',(SELECT MAX(date_day) FROM DEMO.BANKING.DAILY_BANKING))
            GROUP BY 1 ORDER BY 1`, [region, region]),
    ]);
    return Response.json({ filters: { region, category, days }, kpi: kpi[0], monthly, cats, topProducts, campaign, branches, heat, rate });
  } catch (e) {
    return errorResponse(e, 'performance');
  }
}

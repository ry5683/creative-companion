-- Lower the site-wide daily AI ceiling for the founding photographers.
--
-- At 400 AI requests a day across all accounts, a worst-case day costs
-- about $80 in Claude usage. 150 keeps a bad day near $30 while still
-- leaving room for about 10 photographers working normally (a shoot is
-- roughly 7 to 10 requests). Raise it again as more people join:
--   update public.ai_limits set calls_per_day_total = 400;
-- Changes one row only: no tables, functions or scripts are touched.

update public.ai_limits set calls_per_day_total = 150;

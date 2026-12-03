-- Walk-in prices are informational and paid at reception.
-- Retain plan rows for existing membership/payment history.
UPDATE plans
SET is_active=0
WHERE category='walk-in'
   OR LOWER(REPLACE(REPLACE(REPLACE(code,'-',''),'_',''),' ','')) LIKE '%walkin%'
   OR LOWER(REPLACE(REPLACE(REPLACE(name,'-',''),'_',''),' ','')) LIKE '%walkin%';

WITH cohort AS (
  SELECT data->>'userId' AS user_id, min((data->>'occurredAt')::date) AS day
  FROM analytics_events
  WHERE data->>'name' = 'onboarding_step' AND data->'fields'->>'step' = 'completed'
  GROUP BY 1
), activity AS (
  SELECT DISTINCT data->>'userId' AS user_id, (data->>'occurredAt')::date AS day
  FROM analytics_events
  WHERE data->>'name' = 'session_active'
)
SELECT c.day AS cohort, count(*) AS users,
  count(a1.user_id)::numeric / nullif(count(*), 0) AS d1,
  count(a7.user_id)::numeric / nullif(count(*), 0) AS d7,
  count(a30.user_id)::numeric / nullif(count(*), 0) AS d30
FROM cohort c
LEFT JOIN activity a1 ON a1.user_id = c.user_id AND a1.day = c.day + 1
LEFT JOIN activity a7 ON a7.user_id = c.user_id AND a7.day = c.day + 7
LEFT JOIN activity a30 ON a30.user_id = c.user_id AND a30.day = c.day + 30
GROUP BY c.day
ORDER BY c.day;

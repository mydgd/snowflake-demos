ALTER ACCOUNT UNSET AI_SETTINGS;

-- Key pair users and their last key pair login (LOGIN_HISTORY keeps 365 days)
SELECT u.name, u.type, u.last_success_login, MAX(l.event_timestamp) AS last_keypair_login, COUNT(l.event_id) AS keypair_logins_365d
FROM SNOWFLAKE.ACCOUNT_USAGE.USERS u
LEFT JOIN SNOWFLAKE.ACCOUNT_USAGE.LOGIN_HISTORY l
  ON l.user_name = u.name AND l.is_success = 'YES' AND l.first_authentication_factor = 'RSA_KEYPAIR'
WHERE u.deleted_on IS NULL AND u.has_rsa_public_key
GROUP BY ALL ORDER BY last_keypair_login NULLS FIRST;
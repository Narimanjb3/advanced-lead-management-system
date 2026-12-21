SELECT DATABASE() AS selected_db, VERSION() AS server_version,
  @@character_set_database AS charset_db, @@collation_database AS collation_db, @@sql_mode AS sql_mode,
  CASE WHEN DATABASE() IS NULL OR DATABASE() IN ('information_schema','mysql','performance_schema','sys')
       THEN 'STOP: Select the application database in phpMyAdmin' ELSE 'Application database selected: verify its name' END AS selection_status;

SELECT table_name, engine, table_collation FROM information_schema.tables
WHERE table_schema = DATABASE() AND table_type = 'BASE TABLE'
  AND DATABASE() NOT IN ('information_schema','mysql','performance_schema','sys')
ORDER BY table_name;

SELECT table_name, column_name, column_type FROM information_schema.columns
WHERE table_schema = DATABASE() AND table_name IN ('users','leads')
  AND DATABASE() NOT IN ('information_schema','mysql','performance_schema','sys')
ORDER BY table_name, ordinal_position;

SELECT table_name, index_name, GROUP_CONCAT(column_name ORDER BY seq_in_index) AS indexed_columns
FROM information_schema.statistics
WHERE table_schema = DATABASE() AND DATABASE() NOT IN ('information_schema','mysql','performance_schema','sys')
GROUP BY table_name, index_name ORDER BY table_name, index_name;

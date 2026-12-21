DELIMITER //
CREATE PROCEDURE verify_initial_schema()
BEGIN
  DECLARE actual_count INT DEFAULT 0;
  DECLARE persian_name TEXT CHARACTER SET utf8mb4;
  SET persian_name = CONVERT(UNHEX('D8B3D8A7D8B2D8A7') USING utf8mb4);

  INSERT INTO users (id, name, email, role) VALUES ('00000000-0000-4000-8000-000000000001', persian_name, 'test@example.invalid', 'ceo');
  INSERT INTO leads (id, full_name, assigned_to) VALUES ('00000000-0000-4000-8000-000000000002', persian_name, '00000000-0000-4000-8000-000000000001');
  INSERT INTO followup_logs (id, lead_id, call_outcome) VALUES ('00000000-0000-4000-8000-000000000003', '00000000-0000-4000-8000-000000000002', persian_name);
  SELECT COUNT(*) INTO actual_count FROM leads WHERE BINARY full_name = BINARY persian_name;
  IF actual_count <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Unicode round trip failed'; END IF;

  DELETE FROM users WHERE id = '00000000-0000-4000-8000-000000000001';
  SELECT COUNT(*) INTO actual_count FROM leads WHERE assigned_to IS NULL AND id = '00000000-0000-4000-8000-000000000002';
  IF actual_count <> 1 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'User deletion did not clear assignment'; END IF;

  DELETE FROM leads WHERE id = '00000000-0000-4000-8000-000000000002';
  SELECT COUNT(*) INTO actual_count FROM followup_logs WHERE id = '00000000-0000-4000-8000-000000000003';
  IF actual_count <> 0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Lead deletion did not cascade'; END IF;

  START TRANSACTION;
  INSERT INTO crm_settings (id) VALUES ('rollback-check');
  ROLLBACK;
  SELECT COUNT(*) INTO actual_count FROM crm_settings WHERE id = 'rollback-check';
  IF actual_count <> 0 THEN SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT = 'Rollback failed'; END IF;
END//
DELIMITER ;
CALL verify_initial_schema();
DROP PROCEDURE verify_initial_schema;

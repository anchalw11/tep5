ALTER TABLE questionnaire
DROP CONSTRAINT IF EXISTS questionnaire_user_id_fkey;

ALTER TABLE questionnaire
ALTER COLUMN user_id TYPE UUID USING user_id::UUID;

ALTER TABLE questionnaire
ADD CONSTRAINT questionnaire_user_id_fkey
FOREIGN KEY (user_id) REFERENCES users(id);

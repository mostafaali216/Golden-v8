ALTER TABLE chat_messages ADD COLUMN reply_to_id BIGINT NULL;
ALTER TABLE chat_messages ADD COLUMN edited_at DATETIME NULL;
ALTER TABLE chat_messages ADD COLUMN kind VARCHAR(12) NOT NULL DEFAULT 'normal';
ALTER TABLE chat_messages ADD COLUMN forwarded TINYINT NOT NULL DEFAULT 0;
ALTER TABLE chat_messages ADD COLUMN attachment_size BIGINT NULL;
ALTER TABLE chat_messages ADD COLUMN duration_ms INT NULL;
ALTER TABLE chat_participants ADD COLUMN member_role VARCHAR(12) NOT NULL DEFAULT 'member';
ALTER TABLE chat_participants ADD COLUMN pinned TINYINT NOT NULL DEFAULT 0;
ALTER TABLE chat_participants ADD COLUMN muted TINYINT NOT NULL DEFAULT 0;
ALTER TABLE chat_participants ADD COLUMN cleared_before_id BIGINT NOT NULL DEFAULT 0;
ALTER TABLE chat_conversations ADD COLUMN description VARCHAR(300) NULL;
ALTER TABLE chat_conversations ADD COLUMN avatar_path VARCHAR(255) NULL;
ALTER TABLE chat_conversations ADD COLUMN avatar_mime VARCHAR(80) NULL;
CREATE TABLE chat_message_hides (
  message_id BIGINT NOT NULL,
  account_id BIGINT NOT NULL,
  PRIMARY KEY (message_id, account_id),
  CONSTRAINT fk_chat_hides_message FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE,
  CONSTRAINT fk_chat_hides_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);
CREATE TABLE chat_reactions (
  message_id BIGINT NOT NULL,
  account_id BIGINT NOT NULL,
  emoji VARCHAR(16) NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (message_id, account_id),
  CONSTRAINT fk_chat_reactions_message FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE,
  CONSTRAINT fk_chat_reactions_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);
CREATE INDEX chat_messages_reply ON chat_messages(reply_to_id)

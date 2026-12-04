ALTER TABLE accounts ADD COLUMN avatar_path VARCHAR(255) NULL;
ALTER TABLE accounts ADD COLUMN avatar_mime VARCHAR(80) NULL;

CREATE TABLE chat_conversations (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  kind VARCHAR(16) NOT NULL CHECK (kind IN ('direct','group')),
  title VARCHAR(120),
  created_by BIGINT NOT NULL,
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_chat_conversations_creator FOREIGN KEY (created_by) REFERENCES accounts(id)
);

CREATE TABLE chat_participants (
  conversation_id BIGINT NOT NULL,
  account_id BIGINT NOT NULL,
  last_delivered_message_id BIGINT NOT NULL DEFAULT 0,
  last_read_message_id BIGINT NOT NULL DEFAULT 0,
  joined_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (conversation_id, account_id),
  CONSTRAINT fk_chat_participants_conversation FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_chat_participants_account FOREIGN KEY (account_id) REFERENCES accounts(id) ON DELETE CASCADE
);

CREATE TABLE chat_messages (
  id BIGINT NOT NULL AUTO_INCREMENT PRIMARY KEY,
  conversation_id BIGINT NOT NULL,
  sender_id BIGINT NOT NULL,
  body TEXT,
  attachment_path VARCHAR(255),
  attachment_name VARCHAR(255),
  attachment_mime VARCHAR(100),
  created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_chat_messages_conversation FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE,
  CONSTRAINT fk_chat_messages_sender FOREIGN KEY (sender_id) REFERENCES accounts(id)
);

CREATE INDEX chat_conversations_updated ON chat_conversations(updated_at);
CREATE INDEX chat_participants_account ON chat_participants(account_id, conversation_id);
CREATE INDEX chat_messages_conversation ON chat_messages(conversation_id, id);

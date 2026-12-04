ALTER TABLE chat_messages ADD COLUMN deleted_at DATETIME NULL;
CREATE INDEX chat_messages_deleted ON chat_messages(deleted_at);

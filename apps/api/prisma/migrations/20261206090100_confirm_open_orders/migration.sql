-- Orders that were waiting for payment are the confirmed orders of the new workflow (they keep their reservation and
-- their payment status). History is not rewritten: the old rows still say what happened then.
UPDATE "Order" SET "status" = 'CONFIRMED' WHERE "status" = 'PENDING_PAYMENT';

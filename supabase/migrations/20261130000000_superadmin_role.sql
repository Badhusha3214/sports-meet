-- Superadmin: creates meets and their admins, and can open any meet.
-- (Its own migration: a new enum value can only be used after it is committed.)
alter type public.app_role add value if not exists 'superadmin';

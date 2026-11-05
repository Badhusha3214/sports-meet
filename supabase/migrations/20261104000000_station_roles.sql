-- Station logins: officials who only score their own events, plus the call room.
-- (Kept in its own migration: a new enum value can't be used in the transaction that adds it.)

alter type public.app_role add value if not exists 'running';
alter type public.app_role add value if not exists 'shot_put';
alter type public.app_role add value if not exists 'long_jump';
alter type public.app_role add value if not exists 'call_room';

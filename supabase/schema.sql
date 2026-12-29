create extension if not exists citext;

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name citext unique not null
    check (display_name ~* '^[a-z0-9_.-]{3,24}$'),
  telegram citext unique not null
    check (telegram ~ '^[a-z0-9_]{5,32}$'),
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles readable" on public.profiles
  for select using (true);
create policy "insert own profile" on public.profiles
  for insert with check (auth.uid() = id);
create policy "update own profile" on public.profiles
  for update using (auth.uid() = id);

create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, display_name, telegram)
  values (new.id,
          new.raw_user_meta_data->>'display_name',
          new.raw_user_meta_data->>'telegram');
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

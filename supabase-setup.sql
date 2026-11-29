-- ==========================================================================
-- MODY: настройка базы данных Supabase (моды, аккаунты, файлы)
-- Выполни целиком: Supabase → SQL Editor → New query → Run
-- Скрипт можно запускать повторно — ошибок «already exists» не будет.
-- ==========================================================================


-- 1. ПРОФИЛИ -------------------------------------------------------------------
-- Пароли и почты хранит сам Supabase Auth (схема auth, пароли — только в виде хеша).
-- Здесь лежит публичная часть аккаунта: никнейм.
create table if not exists public.profiles (
    id          uuid primary key references auth.users (id) on delete cascade,
    username    text not null check (username ~ '^[A-Za-zА-Яа-яЁё0-9_-]{3,20}$'),
    created_at  timestamptz not null default now()
);

-- Никнейм уникален без учёта регистра (Anna и anna — один и тот же)
create unique index if not exists profiles_username_lower_idx
    on public.profiles (lower(username));

alter table public.profiles enable row level security;

-- Никнеймы видны всем (они показываются как авторы модов). Менять профиль через сайт нельзя.
drop policy if exists "profiles_select_public" on public.profiles;
create policy "profiles_select_public"
    on public.profiles for select
    to anon, authenticated
    using (true);

-- При регистрации автоматически создаём профиль из данных, которые передал сайт
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    insert into public.profiles (id, username)
    values (
        new.id,
        coalesce(new.raw_user_meta_data ->> 'username', 'user_' || substr(new.id::text, 1, 8))
    );
    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
    after insert on auth.users
    for each row execute function public.handle_new_user();

-- Проверка «свободен ли никнейм» — вызывается с сайта до регистрации
create or replace function public.username_available(name text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
    select not exists (
        select 1 from public.profiles where lower(username) = lower(name)
    );
$$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.username_available(text) to anon, authenticated;


-- 2. МОДЫ ----------------------------------------------------------------------
create table if not exists public.mods (
    id          uuid primary key default gen_random_uuid(),
    created_at  timestamptz not null default now(),
    game        text not null check (char_length(game) between 1 and 100),
    title       text not null check (char_length(title) between 1 and 100),
    description text not null default '' check (char_length(description) <= 2000),
    category    text not null default '' check (char_length(category) <= 50),
    version     text not null default '1.0.0' check (char_length(version) <= 20),
    author      text not null default 'Гость' check (char_length(author) <= 50),
    file_name   text check (char_length(file_name) <= 255),
    file_size   bigint check (file_size >= 0),
    images      text[] not null default '{}' check (coalesce(array_length(images, 1), 0) <= 5)
);

-- Колонки, добавленные позже (добавятся и в уже созданную таблицу)
alter table public.mods
    add column if not exists file_path text check (char_length(file_path) <= 300);
alter table public.mods
    add column if not exists user_id uuid references auth.users (id) on delete set null;

-- При добавлении мода автор и владелец берутся из аккаунта, а не от браузера
create or replace function public.set_mod_author()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
    new.user_id := auth.uid();
    select p.username into new.author from public.profiles p where p.id = auth.uid();
    if new.author is null then
        new.author := 'Гость';
    end if;
    return new;
end;
$$;

revoke all on function public.set_mod_author() from public, anon, authenticated;

drop trigger if exists mods_set_author on public.mods;
create trigger mods_set_author
    before insert on public.mods
    for each row execute function public.set_mod_author();

-- Права (Row Level Security)
-- Читать моды может кто угодно, добавлять — только вошедшие пользователи.
-- Менять и удалять через сайт нельзя.
alter table public.mods enable row level security;

drop policy if exists "mods_select_public" on public.mods;
create policy "mods_select_public"
    on public.mods for select
    to anon, authenticated
    using (true);

drop policy if exists "mods_insert_public" on public.mods;          -- старое правило (для всех)
drop policy if exists "mods_insert_authenticated" on public.mods;
create policy "mods_insert_authenticated"
    on public.mods for insert
    to authenticated
    with check (user_id = auth.uid());

-- Доступ к таблицам через API
grant usage on schema public to anon, authenticated;
grant select on public.profiles to anon, authenticated;
grant select on public.mods to anon, authenticated;
revoke insert on public.mods from anon;
grant insert on public.mods to authenticated;


-- 3. ХРАНИЛИЩЕ: ФОТО МОДОВ ---------------------------------------------------------
-- Публичный бакет: только JPEG, до 5 МБ на файл (сайт сам сжимает фото в JPEG).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mod-images', 'mod-images', true, 5242880, array['image/jpeg'])
on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "mod_images_insert_public" on storage.objects;         -- старое правило (для всех)
drop policy if exists "mod_images_insert_authenticated" on storage.objects;
create policy "mod_images_insert_authenticated"
    on storage.objects for insert
    to authenticated
    with check (bucket_id = 'mod-images');


-- 4. ХРАНИЛИЩЕ: АРХИВЫ МОДОВ -------------------------------------------------------
-- Публичный бакет: только ZIP / RAR / 7Z, до 50 МБ на файл
-- (50 МБ — максимум для бесплатного тарифа Supabase).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
    'mod-files', 'mod-files', true, 52428800,
    array[
        'application/zip',
        'application/x-zip-compressed',
        'application/vnd.rar',
        'application/x-rar-compressed',
        'application/x-7z-compressed'
    ]
)
on conflict (id) do update
    set public = excluded.public,
        file_size_limit = excluded.file_size_limit,
        allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "mod_files_insert_public" on storage.objects;          -- старое правило (для всех)
drop policy if exists "mod_files_insert_authenticated" on storage.objects;
create policy "mod_files_insert_authenticated"
    on storage.objects for insert
    to authenticated
    with check (bucket_id = 'mod-files');
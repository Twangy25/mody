-- ==========================================================================
-- MODY: настройка базы данных Supabase
-- Выполни целиком один раз: Supabase → SQL Editor → New query → Run
-- ==========================================================================

-- 1. Таблица модов -----------------------------------------------------------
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

-- 2. Права доступа (Row Level Security) ---------------------------------------
-- Читать моды может кто угодно, добавлять — тоже (пока нет авторизации).
-- Менять и удалять через сайт нельзя.
alter table public.mods enable row level security;

create policy "mods_select_public"
    on public.mods for select
    to anon, authenticated
    using (true);

create policy "mods_insert_public"
    on public.mods for insert
    to anon, authenticated
    with check (true);

-- Доступ к таблице через API (нужен, если при создании проекта была выключена
-- опция «Grant API access to new tables automatically»). Только чтение и добавление.
grant usage on schema public to anon, authenticated;
grant select, insert on public.mods to anon, authenticated;

-- 3. Хранилище для фото модов ---------------------------------------------------
-- Публичный бакет: только JPEG, до 5 МБ на файл
-- (сайт сам сжимает фото в JPEG перед загрузкой).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('mod-images', 'mod-images', true, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

create policy "mod_images_insert_public"
    on storage.objects for insert
    to anon, authenticated
    with check (bucket_id = 'mod-images');

// ==========================================
// Настройки подключения к Supabase (js/config.js)
// ==========================================
// Где взять: Supabase → Project Settings → API / API Keys.
//
// URL проекта и Publishable key (sb_publishable_...) можно хранить в публичном
// репозитории — они рассчитаны на работу в браузере, а доступ к данным
// ограничивают правила (RLS) из supabase-setup.sql.
//
// Secret key (sb_secret_...) и service_role сюда НЕЛЬЗЯ вставлять ни при каких условиях.

export const SUPABASE_URL = 'https://lltdcqdqaimydpqpyxvw.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_bLuUQ_kWysP384AYTxN4jA_bXMFl2zt';
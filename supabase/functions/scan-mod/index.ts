// Edge Function scan-mod: проверяет архив мода через VirusTotal и записывает результат в таблицу mods.
//
// Вызов с сайта:  supabase.functions.invoke('scan-mod', { body: { mod_id } })
// Вызывать может только автор мода. Функция сама:
//   1) берёт файл из закрытого бакета mod-files,
//   2) смотрит, знает ли VirusTotal такой файл (по SHA-256), и если нет — отправляет его,
//   3) ждёт результат до ~100 секунд; если не успел, возвращает "scanning", сайт спросит ещё раз.
//
// Секреты: VT_API_KEY (ключ VirusTotal). SUPABASE_URL, SUPABASE_ANON_KEY и
// SUPABASE_SERVICE_ROLE_KEY Supabase подставляет сам.

import { createClient } from 'jsr:@supabase/supabase-js@2';

const VT = 'https://www.virustotal.com/api/v3';
const VT_KEY = Deno.env.get('VT_API_KEY') ?? '';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;
const BUCKET = 'mod-files';

const DIRECT_UPLOAD_LIMIT = 31 * 1024 * 1024; // прямая загрузка на VirusTotal — до 32 МБ, остальное через upload_url
const MAX_WAIT_MS = 100_000;                  // сколько функция ждёт результат сама
const POLL_EVERY_MS = 20_000;                 // бесплатный ключ: 4 запроса в минуту
const FRESH_REPORT_DAYS = 30;                 // готовому отчёту VirusTotal верим, если ему не больше 30 дней
const MIN_ENGINES = 10;                       // меньше движков ответило — результату не доверяем
const INFECTED_FROM = 3;                      // столько «malicious» и больше — угроза

const CORS = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS'
};

const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class VtRateLimit extends Error {}

async function vt(path: string, init: RequestInit = {}): Promise<Response> {
    const res = await fetch(path.startsWith('http') ? path : VT + path, {
        ...init,
        headers: { 'x-apikey': VT_KEY, accept: 'application/json', ...(init.headers ?? {}) }
    });
    if (res.status === 429) throw new VtRateLimit('VirusTotal: слишком много запросов');
    return res;
}

async function sha256Hex(buf: ArrayBuffer): Promise<string> {
    const digest = await crypto.subtle.digest('SHA-256', buf);
    return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

type Stats = Record<string, number>;

// Итог по статистике движков
function verdict(stats: Stats) {
    const malicious = stats.malicious ?? 0;
    const suspicious = stats.suspicious ?? 0;
    const engines = malicious + suspicious + (stats.undetected ?? 0) + (stats.harmless ?? 0);
    let status: 'clean' | 'flagged' | 'infected' | 'error';
    if (engines < MIN_ENGINES) status = 'error'; // файл не разобрали (например, архив с паролем)
    else if (malicious >= INFECTED_FROM) status = 'infected';
    else if (malicious >= 1 || suspicious >= 2) status = 'flagged';
    else status = 'clean';
    return { status, detections: malicious + suspicious, engines };
}

Deno.serve(async (req) => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
    if (req.method !== 'POST') return json({ error: 'method not allowed' }, 405);
    if (!VT_KEY) return json({ error: 'VT_API_KEY не задан в секретах функции' }, 500);

    // Кто вызывает
    const authHeader = req.headers.get('Authorization') ?? '';
    const userClient = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } });
    const { data: userData } = await userClient.auth.getUser();
    const user = userData?.user;
    if (!user) return json({ error: 'нужно войти в аккаунт' }, 401);

    let modId = '';
    try { modId = String((await req.json()).mod_id ?? ''); } catch { /* пустое тело */ }
    if (!/^[0-9a-f-]{36}$/i.test(modId)) return json({ error: 'неверный mod_id' }, 400);

    const admin = createClient(SUPABASE_URL, SERVICE_KEY);
    const { data: mod } = await admin
        .from('mods')
        .select('id, user_id, file_path, scan_status, file_sha256, vt_analysis_id, scan_detections, scan_engines')
        .eq('id', modId)
        .maybeSingle();
    if (!mod) return json({ error: 'мод не найден' }, 404);
    if (mod.user_id !== user.id) return json({ error: 'проверять можно только свои моды' }, 403);

    const result = (status: string, extra: Record<string, unknown> = {}) =>
        json({ status, detections: mod.scan_detections, engines: mod.scan_engines, sha256: mod.file_sha256, ...extra });

    if (!mod.file_path) {
        await admin.from('mods').update({ scan_status: 'clean' }).eq('id', modId);
        return result('clean');
    }
    if (['clean', 'flagged', 'infected'].includes(mod.scan_status)) return result(mod.scan_status);

    // Занимаем мод: параллельные вызовы не должны отправить файл дважды
    const staleBefore = new Date(Date.now() - 15_000).toISOString();
    const { data: claimed } = await admin
        .from('mods')
        .update({ scan_checked_at: new Date().toISOString() })
        .eq('id', modId)
        .or(`scan_checked_at.is.null,scan_checked_at.lt.${staleBefore}`)
        .select('id');
    if (!claimed?.length) return result(mod.scan_status, { retry_after: 20 });

    const finish = async (stats: Stats, sha: string) => {
        const v = verdict(stats);
        await admin.from('mods').update({
            scan_status: v.status,
            scan_detections: v.detections,
            scan_engines: v.engines,
            file_sha256: sha,
            scanned_at: new Date().toISOString()
        }).eq('id', modId);
        return json({ status: v.status, detections: v.detections, engines: v.engines, sha256: sha });
    };

    // Спрашиваем VirusTotal, как идёт анализ. Возвращает статистику, когда он завершён.
    const pollAnalysis = async (analysisId: string): Promise<Stats | null> => {
        const res = await vt(`/analyses/${analysisId}`);
        if (!res.ok) throw new Error(`VirusTotal /analyses: ${res.status}`);
        const attrs = (await res.json()).data?.attributes;
        return attrs?.status === 'completed' ? (attrs.stats as Stats) : null;
    };

    try {
        let analysisId: string = mod.vt_analysis_id ?? '';
        let sha: string = mod.file_sha256 ?? '';

        if (!analysisId) {
            // 1. Берём файл из закрытого бакета
            const { data: blob, error: dlError } = await admin.storage.from(BUCKET).download(mod.file_path);
            if (dlError || !blob) throw new Error(`не удалось прочитать файл из хранилища: ${dlError?.message}`);
            const buf = await blob.arrayBuffer();
            sha = await sha256Hex(buf);

            // 2. VirusTotal уже знает этот файл?
            const known = await vt(`/files/${sha}`);
            if (known.ok) {
                const attrs = (await known.json()).data?.attributes;
                const ageDays = (Date.now() / 1000 - (attrs?.last_analysis_date ?? 0)) / 86400;
                if (attrs?.last_analysis_stats && ageDays <= FRESH_REPORT_DAYS) {
                    return await finish(attrs.last_analysis_stats as Stats, sha);
                }
            } else if (known.status !== 404) {
                throw new Error(`VirusTotal /files: ${known.status}`);
            }

            // 3. Отправляем файл
            let uploadUrl = `${VT}/files`;
            if (buf.byteLength > DIRECT_UPLOAD_LIMIT) {
                const urlRes = await vt('/files/upload_url');
                if (!urlRes.ok) throw new Error(`VirusTotal upload_url: ${urlRes.status}`);
                uploadUrl = (await urlRes.json()).data;
            }
            const form = new FormData();
            form.append('file', new Blob([buf]), 'mod' + (mod.file_path.match(/\.[a-z0-9]+$/i)?.[0] ?? '.zip'));
            const up = await vt(uploadUrl, { method: 'POST', body: form });
            if (!up.ok) throw new Error(`VirusTotal upload: ${up.status}`);
            analysisId = (await up.json()).data?.id;
            if (!analysisId) throw new Error('VirusTotal не вернул номер анализа');

            await admin.from('mods').update({
                scan_status: 'scanning', vt_analysis_id: analysisId, file_sha256: sha
            }).eq('id', modId);
        }

        // 4. Ждём результат
        const started = Date.now();
        while (true) {
            const stats = await pollAnalysis(analysisId);
            if (stats) return await finish(stats, sha);
            if (Date.now() - started + POLL_EVERY_MS > MAX_WAIT_MS) break;
            await sleep(POLL_EVERY_MS);
        }
        return json({ status: 'scanning', sha256: sha, retry_after: 20 });
    } catch (err) {
        if (err instanceof VtRateLimit) return json({ status: mod.scan_status, retry_after: 60 });
        console.error('scan-mod:', err);
        return json({ error: String((err as Error).message ?? err), status: mod.scan_status, retry_after: 60 }, 500);
    }
});
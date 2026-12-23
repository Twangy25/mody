import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

// ==========================================
// MODY — основная логика (js/main.js)
// ==========================================

// База данных (Supabase). Ключи лежат в js/config.js
const IMAGES_BUCKET = 'mod-images';
const FILES_BUCKET = 'mod-files';
const AVATARS_BUCKET = 'avatars';
const AVATARS_URL_PREFIX = `${SUPABASE_URL}/storage/v1/object/public/${AVATARS_BUCKET}/`;
const AVATAR_SIZE = 256;                    // аватарка обрезается до квадрата 256×256
const MAX_AVATAR_SOURCE = 10 * 1024 * 1024; // исходное фото — до 10 МБ
const IMAGES_URL_PREFIX = `${SUPABASE_URL}/storage/v1/object/public/${IMAGES_BUCKET}/`;
const dbReady = SUPABASE_URL.startsWith('https://') && !SUPABASE_URL.includes('YOUR')
             && !!SUPABASE_KEY && !SUPABASE_KEY.includes('YOUR');
const supabase = dbReady ? createClient(SUPABASE_URL, SUPABASE_KEY) : null;
const HOME_TITLE = 'MODY — Платформа модов';

// Архив мода
const DROPZONE_DEFAULT_HINT = 'ZIP, RAR или 7Z – до 50 МБ';
const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 МБ — лимит файла в Supabase Storage на бесплатном тарифе
const ALLOWED_EXT = ['.zip', '.rar', '.7z'];
const FILE_MIME = {
    '.zip': 'application/zip',
    '.rar': 'application/vnd.rar',
    '.7z': 'application/x-7z-compressed'
};

// Фото мода
const MAX_IMAGES = 5;
const MAX_IMAGE_SIZE = 10 * 1024 * 1024; // 10 МБ на исходный файл
const IMAGE_MAX_SIDE = 1280;              // фото уменьшаются до 1280 px по большей стороне
const IMAGE_QUALITY = 0.75;               // качество JPEG при сжатии
const ALLOWED_IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const IMAGE_DEFAULT_HINT = `PNG, JPG или WEBP – до ${MAX_IMAGES} фото, первое станет обложкой`;

// ---------- Список игр (единый источник для слайдера, страницы «Все игры» и select'ов) ----------
// Чтобы добавить игру — просто добавь строку сюда.
const GAMES = [
    { name: 'Cyberpunk 2077',              color: '#1e293b', gradient: 'linear-gradient(135deg, #0e3a47, #07151a)' },
    { name: 'The Elder Scrolls V: Skyrim', color: '#064e3b', gradient: 'linear-gradient(135deg, #064e3b, #022c22)' },
    { name: 'Minecraft',                   color: '#4c1d95', gradient: 'linear-gradient(135deg, #4c1d95, #2e1065)' },
    { name: 'S.T.A.L.K.E.R. 2',            color: '#450a0a', gradient: 'linear-gradient(135deg, #450a0a, #1a0505)' },
    { name: "Baldur's Gate 3",             color: '#854d0e', gradient: 'linear-gradient(135deg, #854d0e, #422006)' },
    { name: 'The Witcher 3',               color: '#1e3a8a', gradient: 'linear-gradient(135deg, #1e3a8a, #172554)' },
    { name: 'Rimworld',                    color: '#9a3412', gradient: 'linear-gradient(135deg, #9a3412, #431407)' },
    { name: 'HOI 4',                       color: '#3f3f46', gradient: 'linear-gradient(135deg, #3f3f46, #18181b)' },
    { name: 'Factorio',                    color: '#a16207', gradient: 'linear-gradient(135deg, #a16207, #422006)' }
];
const DEFAULT_GRADIENT = 'linear-gradient(135deg, #1e293b, #0f172a)';

function gameGradient(name) {
    return GAMES.find(g => g.name === name)?.gradient || DEFAULT_GRADIENT;
}

// ---------- Элементы ----------
const authModal = document.getElementById('authModal');
const uploadModal = document.getElementById('uploadModal');
const modDetailModal = document.getElementById('modDetailModal');
const settingsModal = document.getElementById('settingsModal');
const editModModal = document.getElementById('editModModal');
const authBtn = document.getElementById('authBtn');
const uploadBtn = document.getElementById('uploadBtn');

const homeView = document.getElementById('homeView');
const gamesView = document.getElementById('gamesView');
const gamesGrid = document.getElementById('gamesGrid');
const gamesEmpty = document.getElementById('gamesEmpty');
const gamesSearch = document.getElementById('gamesSearch');
const gamesSlider = document.querySelector('.games-slider');

const modsGrid = document.querySelector('.mods-grid');
const gameFilter = document.querySelector('.sidebar .select-custom');

const registerView = document.getElementById('registerView');
const loginView = document.getElementById('loginView');

// ---------- Утилиты ----------

// Защита от XSS: всё, что вводит пользователь, экранируем перед вставкой в innerHTML
function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

// ---------- Работа с базой данных (Supabase) ----------

const modsCache = new Map(); // id -> мод (чтобы открывать детальную страницу без повторного запроса)

function rowToMod(row) {
    return {
        id: String(row.id),
        game: row.game,
        title: row.title,
        description: row.description,
        category: row.category,
        version: row.version,
        author: row.author,
        fileName: row.file_name,
        fileSize: row.file_size || 0,
        filePath: row.file_path || '',
        userId: row.user_id || '',
        fullDescription: row.full_description || '',
        gameVersions: row.game_versions || '',
        installNotes: row.install_notes || '',
        updatedAt: row.updated_at || '',
        downloads: Number(row.downloads) || 0,
        ratingAvg: Number(row.rating_avg) || 0,
        ratingCount: Number(row.rating_count) || 0,
        images: Array.isArray(row.images) ? row.images : [],
        banned: row.banned === true,
        banReason: row.ban_reason || '',
        scanStatus: row.scan_status || 'clean',
        scanDetections: row.scan_detections ?? null,
        scanEngines: row.scan_engines ?? null,
        sha256: row.file_sha256 || '',
        createdAt: row.created_at
    };
}

async function fetchMods() {
    const { data, error } = await supabase
        .from('mods')
        .select('*')
        .order('created_at', { ascending: false })
        .limit(200);
    if (error) throw error;
    return data.map(rowToMod);
}

function stepError(step, error) {
    const err = new Error(`${step}: ${error.message || error}`);
    err.cause = error;
    return err;
}

// Сначала загружаем фото в Storage, затем сохраняем запись о моде в таблицу
async function createMod(mod, imageDataUrls, file) {
    // 1. Архив мода → бакет mod-files (в имени файла только латиница, оригинальное имя хранится в таблице)
    const lowerName = file.name.toLowerCase();
    const ext = ALLOWED_EXT.find(e => lowerName.endsWith(e)) || '.zip';
    const filePath = `${mod.id}/mod${ext}`;
    const { error: fileError } = await supabase.storage
        .from(FILES_BUCKET)
        .upload(filePath, file, { contentType: FILE_MIME[ext], cacheControl: '3600', upsert: false });
    if (fileError) throw stepError('загрузка архива', fileError);

    // 2. Фото → бакет mod-images
    const paths = [];
    for (let i = 0; i < imageDataUrls.length; i++) {
        const blob = await (await fetch(imageDataUrls[i])).blob();
        const path = `${mod.id}/${i}.jpg`;
        const { error } = await supabase.storage
            .from(IMAGES_BUCKET)
            .upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
        if (error) throw stepError('загрузка фото', error);
        paths.push(path);
    }

    const images = paths.map(p => supabase.storage.from(IMAGES_BUCKET).getPublicUrl(p).data.publicUrl);

    const { error } = await supabase.from('mods').insert({
        id: mod.id,
        game: mod.game,
        title: mod.title,
        description: mod.description,
        category: mod.category,
        version: mod.version,
        file_name: mod.fileName,
        file_size: mod.fileSize,
        file_path: filePath,
        game_versions: mod.gameVersions || null,
        images
    });
    if (error) throw stepError('сохранение записи в базу', error);

    const saved = { ...mod, filePath, images, scanStatus: 'pending', createdAt: new Date().toISOString() };
    queueScan(saved.id); // проверка VirusTotal идёт в фоне, публикация её не ждёт
    return saved;
}

// Принимаем только картинки из нашего бакета (защита от подставных ссылок в базе)
function isSafeImageUrl(src) {
    return typeof src === 'string' && src.startsWith(IMAGES_URL_PREFIX) && !/['"()\s]/.test(src);
}

function safeImages(mod) {
    if (!Array.isArray(mod?.images)) return [];
    return mod.images.filter(isSafeImageUrl).slice(0, MAX_IMAGES);
}

// Сообщение в сетке модов («Загружаем…», ошибка). Пустой текст — убрать сообщение.
function showModsNotice(text) {
    if (!modsGrid) return;
    let notice = modsGrid.querySelector('.mods-notice');
    if (!text) { notice?.remove(); return; }
    if (!notice) {
        notice = document.createElement('div');
        notice.className = 'mods-notice';
        modsGrid.prepend(notice);
    }
    notice.textContent = text;
}

function formatFileSize(bytes) {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
    return `${Math.max(1, Math.round(bytes / 1024))} КБ`;
}

function setTextById(id, text) {
    document.querySelectorAll(`[id="${id}"]`).forEach(el => {
        el.textContent = text;
    });
}

// Общая логика drag-and-drop для зон загрузки
function bindDropzone(zone, onDrop) {
    ['dragenter', 'dragover', 'dragleave', 'drop'].forEach(eventName => {
        zone.addEventListener(eventName, (e) => {
            e.preventDefault();
            e.stopPropagation();
        });
    });
    ['dragenter', 'dragover'].forEach(eventName => {
        zone.addEventListener(eventName, () => zone.classList.add('is-dragover'));
    });
    ['dragleave', 'drop'].forEach(eventName => {
        zone.addEventListener(eventName, () => zone.classList.remove('is-dragover'));
    });
    zone.addEventListener('drop', (e) => {
        if (e.dataTransfer.files.length > 0) onDrop(e.dataTransfer.files);
    });
}

// Ссылки-заглушки href="#" ничего не делают (иначе они бы сбрасывали страницу «Все игры»)
document.addEventListener('click', (e) => {
    const link = e.target.closest('a[href="#"]');
    if (link) e.preventDefault();
});

// ---------- Модальные окна ----------

function openModal(modal) {
    if (!modal) return;
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.classList.add('modal-open');
}

function closeModal(modal) {
    if (!modal) return;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');

    // Окно входа/регистрации всегда возвращаем в состояние «Регистрация»
    if (modal === authModal) {
        showRegisterView();
        clearAuthMessages();
    }
    if (modal === settingsModal) resetSettingsForms();
    if (modal === editModModal) setFormMessage('editModMessage', '');
    if (modal === guideEditorModal) resetGuideEditor();

    if (!document.querySelector('.modal.is-open')) {
        document.body.classList.remove('modal-open');
    }
}

// Кнопка профиля (вход / меню пользователя) обрабатывается в разделе «Аккаунты»
uploadBtn?.addEventListener('click', (e) => {
    e.preventDefault();
    // Загружать моды могут только вошедшие пользователи
    if (supabase && !currentUser) {
        requireLogin();
        return;
    }
    openModal(uploadModal);
});

// Закрытие по крестику, оверлею и кнопке «Отмена»
document.querySelectorAll('[data-close]').forEach(el => {
    el.addEventListener('click', () => closeModal(el.closest('.modal')));
});

// Закрытие по Esc (закрывается самое верхнее из открытых окон)
document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    const opened = document.querySelectorAll('.modal.is-open');
    if (opened.length) closeModal(opened[opened.length - 1]);
});

// ---------- Вход / Регистрация ----------

function showRegisterView() {
    loginView?.classList.add('hidden');
    registerView?.classList.remove('hidden');
}

function showLoginView() {
    registerView?.classList.add('hidden');
    loginView?.classList.remove('hidden');
}

document.getElementById('showLogin')?.addEventListener('click', (e) => {
    e.preventDefault();
    clearAuthMessages();
    showLoginView();
});

document.getElementById('showRegister')?.addEventListener('click', (e) => {
    e.preventDefault();
    clearAuthMessages();
    showRegisterView();
});

document.querySelectorAll('.toggle-password').forEach(btn => {
    btn.addEventListener('click', () => {
        const input = btn.previousElementSibling;
        if (!input) return;
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        btn.style.color = show ? 'var(--accent)' : 'var(--text-muted)';
    });
});

// ==========================================
// АККАУНТЫ (Supabase Auth)
// ==========================================
// Пароли хранит и шифрует сам Supabase (таблица auth.users) — в нашем коде и в наших таблицах их нет.
// Никнейм попадает в таблицу profiles (её заполняет триггер в базе).

const USERNAME_RE = /^[A-Za-zА-Яа-яЁё0-9_-]{3,20}$/;
const authBtnOriginalHtml = authBtn ? authBtn.innerHTML : '';
let currentUser = null;
let authReady = false;     // true, когда стало известно, вошёл ли пользователь
let currentProfile = null;   // { id, username, avatar_url } из таблицы profiles
let currentAvatarUrl = '';
let userMenu = null;

function currentUsername() {
    if (!currentUser) return 'Гость';
    return currentProfile?.username || currentUser.user_metadata?.username || currentUser.email?.split('@')[0] || 'Пользователь';
}

// Сообщение под формой: ошибка (по умолчанию) или информация
function setFormMessage(id, text, type = 'error') {
    const el = document.getElementById(id);
    if (!el) return;
    el.textContent = text || '';
    el.classList.toggle('hidden', !text);
    el.classList.toggle('is-info', type === 'info');
}

function clearAuthMessages() {
    setFormMessage('registerMessage', '');
    setFormMessage('loginMessage', '');
}

function setButtonBusy(btn, busy, text) {
    if (!btn) return;
    if (busy) {
        btn.dataset.label = btn.textContent;
        btn.textContent = text;
        btn.disabled = true;
    } else {
        btn.textContent = btn.dataset.label || btn.textContent;
        btn.disabled = false;
    }
}

function authErrorText(error) {
    switch (error?.code) {
        case 'user_already_exists':
        case 'email_exists':
            return 'Эта почта уже зарегистрирована. Попробуй войти.';
        case 'weak_password':
            return 'Пароль слишком слабый: нужно не менее 8 символов, буквы и цифры.';
        case 'invalid_credentials':
            return 'Неверная почта или пароль.';
        case 'email_not_confirmed':
            return 'Почта не подтверждена. Открой письмо от MODY и перейди по ссылке в нём.';
        case 'over_email_send_rate_limit':
        case 'over_request_rate_limit':
            return 'Слишком много попыток. Подожди немного и попробуй снова.';
        case 'email_address_invalid':
            return 'Эта почта не подходит. Проверь адрес.';
        case 'email_address_not_authorized':
            return 'На этот адрес сейчас нельзя отправить письмо. Попробуй другую почту.';
        case 'same_password':
            return 'Новый пароль совпадает со старым. Придумай другой.';
        case 'reauthentication_needed':
        case 'reauthentication_not_valid':
            return 'Для смены пароля нужно войти заново. Выйди из аккаунта, войди снова и повтори.';
        case 'signup_disabled':
            return 'Регистрация сейчас отключена.';
        default:
            console.error('Ошибка авторизации:', error);
            return 'Не получилось. Попробуй ещё раз чуть позже.';
    }
}

// Просим войти (например, перед загрузкой мода)
function requireLogin(message = 'Войди в аккаунт, чтобы загружать моды.') {
    showLoginView();
    setFormMessage('loginMessage', message, 'info');
    openModal(authModal);
}

// Кнопка профиля в шапке: после входа показывает инициалы и меню с кнопкой «Выйти»
function buildUserMenu() {
    userMenu = document.createElement('div');
    userMenu.className = 'user-menu hidden';
    userMenu.innerHTML = `
        <div class="user-menu__name"></div>
        <div class="user-menu__email"></div>
        <button type="button" class="user-menu__item user-menu__profile">Мой профиль</button>
        <button type="button" class="user-menu__item user-menu__mine">Мои работы</button>
        <button type="button" class="user-menu__item user-menu__guides">Мои руководства</button>
        <button type="button" class="user-menu__item user-menu__favorites">Избранное</button>
        <button type="button" class="user-menu__item user-menu__admin hidden">Админ-панель</button>
        <button type="button" class="user-menu__item user-menu__settings">Настройки</button>
        <button type="button" class="user-menu__logout">Выйти</button>
    `;
    authBtn.parentElement.appendChild(userMenu);
    userMenu.querySelector('.user-menu__logout').addEventListener('click', logout);
    userMenu.querySelector('.user-menu__profile').addEventListener('click', () => goToProfile(currentUsername()));
    userMenu.querySelector('.user-menu__mine').addEventListener('click', openMyWorks);
    userMenu.querySelector('.user-menu__guides').addEventListener('click', openMyGuides);
    userMenu.querySelector('.user-menu__favorites').addEventListener('click', openFavorites);
    userMenu.querySelector('.user-menu__settings').addEventListener('click', openSettings);
    const adminItem = userMenu.querySelector('.user-menu__admin');
    adminItem.classList.toggle('hidden', !isAdmin);
    adminItem.addEventListener('click', () => {
        userMenu.classList.add('hidden');
        if (location.hash === '#admin') route();
        else location.hash = '#admin';
    });
}

function updateAuthUI() {
    if (!authBtn) return;

    if (currentUser) {
        fillAvatar(authBtn, currentAvatarUrl, currentUsername());
        authBtn.classList.add('is-logged-in');
        authBtn.title = currentUsername();
        if (!userMenu) buildUserMenu();
        userMenu.querySelector('.user-menu__name').textContent = currentUsername();
        userMenu.querySelector('.user-menu__email').textContent = currentUser.email || '';
    } else {
        authBtn.innerHTML = authBtnOriginalHtml;
        authBtn.classList.remove('is-logged-in');
        authBtn.removeAttribute('title');
        userMenu?.classList.add('hidden');
    }
}

authBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    if (currentUser) userMenu?.classList.toggle('hidden');
    else openModal(authModal);
});

// Меню закрывается по клику вне него и по Esc
document.addEventListener('click', (e) => {
    if (userMenu && !userMenu.contains(e.target)) userMenu.classList.add('hidden');
});
document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') userMenu?.classList.add('hidden');
});

async function logout() {
    userMenu?.classList.add('hidden');
    if (!supabase) return;
    const { error } = await supabase.auth.signOut();
    if (error) console.error('Ошибка выхода:', error);
}

function initAuth() {
    updateAuthUI();
    if (!supabase) return;
    // Сработает при загрузке страницы (восстановление сессии), входе и выходе
    supabase.auth.onAuthStateChange((_event, session) => {
        const previousId = currentUser?.id;
        const firstCall = !authReady;
        authReady = true;
        currentUser = session?.user ?? null;
        if (!currentUser) {
            currentProfile = null;
            currentAvatarUrl = '';
        }
        updateAuthUI();
        // Запросы к Supabase не делаем прямо внутри обработчика — откладываем
        if (currentUser && currentProfile?.id !== currentUser.id) setTimeout(loadProfile, 0);

        // Страницы «Мои работы» и «Мои руководства» следят за входом и выходом
        const onProtected = ['#my-works', '#my-guides', '#favorites'].includes(location.hash);
        const userChanged = firstCall || previousId !== currentUser?.id;
        if (userChanged) {
            adminChecked = false;
            isAdmin = false;
            setTimeout(refreshAdminStatus, 0);
        }
        if (onProtected) {
            if (!currentUser && !firstCall) location.hash = '#home';   // вышел — уходим с этой страницы
            else if (userChanged) {
                if (location.hash === '#my-works') renderMyWorks();
                else if (location.hash === '#favorites') renderFavorites();
                else renderMyGuides();
            }
        } else if (location.hash.startsWith('#guide/') && userChanged) {
            renderGuideReader(decodeURIComponent(location.hash.slice(7))); // черновики видны только автору
        } else if (location.hash.startsWith('#user/') && userChanged) {
            renderProfileFromHash(); // кнопки «это ты» и «Избранное» зависят от того, кто вошёл
        }

        // Избранное: после входа загружаем, после выхода очищаем
        if (!currentUser) {
            favoriteIds.clear();
            paintFavorites();
        } else if (firstCall || previousId !== currentUser.id) {
            setTimeout(loadFavorites, 0);
        }

        renderReviewsIfOpen();
        if (settingsModal?.classList.contains('is-open')) fillSettings(); // например, пришло подтверждение смены почты
    });
}

// Регистрация
document.getElementById('registerForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setFormMessage('registerMessage', '');

    if (!supabase) {
        setFormMessage('registerMessage', 'База данных не подключена: заполни js/config.js.');
        return;
    }

    const username = document.getElementById('regUsername').value.trim();
    const email = document.getElementById('regEmail').value.trim();
    const password = document.getElementById('regPassword').value;

    if (!USERNAME_RE.test(username)) {
        setFormMessage('registerMessage', 'Никнейм: от 3 до 20 символов — буквы, цифры, «_» или «-».');
        return;
    }
    const strong = password.length >= 8 && /[A-Za-zА-Яа-яЁё]/.test(password) && /\d/.test(password);
    if (!strong) {
        setFormMessage('registerMessage', 'Пароль должен быть не короче 8 символов и содержать буквы и цифры.');
        return;
    }

    const submitBtn = e.target.querySelector('button[type="submit"]');
    setButtonBusy(submitBtn, true, 'Создаём профиль…');

    try {
        // Никнейм должен быть уникальным (без учёта регистра)
        const { data: free, error: freeError } = await supabase.rpc('username_available', { name: username });
        if (freeError) throw freeError;
        if (!free) {
            setFormMessage('registerMessage', 'Этот никнейм уже занят.');
            return;
        }

        const { data, error } = await supabase.auth.signUp({
            email,
            password,
            options: {
                data: { username },
                emailRedirectTo: `${location.origin}${location.pathname}`
            }
        });

        if (error) {
            setFormMessage('registerMessage', authErrorText(error));
            return;
        }
        // Если почта уже занята, Supabase при включённом подтверждении отвечает без ошибки, но без identities
        if (data.user && Array.isArray(data.user.identities) && data.user.identities.length === 0) {
            setFormMessage('registerMessage', 'Эта почта уже зарегистрирована. Попробуй войти.');
            return;
        }

        e.target.reset();
        if (data.session) {
            closeModal(authModal); // подтверждение почты выключено — сразу вошли
        } else {
            showLoginView();
            setFormMessage('loginMessage', `Мы отправили письмо на ${email}. Подтверди почту по ссылке в нём, затем войди.`, 'info');
        }
    } catch (err) {
        console.error('Ошибка регистрации:', err);
        setFormMessage('registerMessage', 'Не удалось создать профиль. Возможно, никнейм уже занят — попробуй другой.');
    } finally {
        setButtonBusy(submitBtn, false);
    }
});

// Вход
document.getElementById('loginForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setFormMessage('loginMessage', '');

    if (!supabase) {
        setFormMessage('loginMessage', 'База данных не подключена: заполни js/config.js.');
        return;
    }

    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value;

    const submitBtn = e.target.querySelector('button[type="submit"]');
    setButtonBusy(submitBtn, true, 'Входим…');

    try {
        const { error } = await supabase.auth.signInWithPassword({ email, password });
        if (error) {
            setFormMessage('loginMessage', authErrorText(error));
            return;
        }
        e.target.reset();
        closeModal(authModal);
    } catch (err) {
        console.error('Ошибка входа:', err);
        setFormMessage('loginMessage', 'Не получилось войти. Попробуй ещё раз чуть позже.');
    } finally {
        setButtonBusy(submitBtn, false);
    }
});

// ==========================================
// НАСТРОЙКИ ПРОФИЛЯ (аватарка, смена пароля)
// ==========================================

function isSafeAvatarUrl(url) {
    return typeof url === 'string' && url.startsWith(AVATARS_URL_PREFIX) && !/['"()\s<>]/.test(url);
}

// Аватарка (картинка) или инициалы, если фото нет
function fillAvatar(el, url, username) {
    if (!el) return;
    el.replaceChildren();
    if (isSafeAvatarUrl(url)) {
        const img = document.createElement('img');
        img.src = url;
        img.alt = '';
        img.className = 'avatar-img';
        el.appendChild(img);
    } else {
        el.textContent = getInitials(username);
    }
}

async function loadProfile() {
    if (!supabase || !currentUser) return;
    const userId = currentUser.id;

    const { data, error } = await supabase
        .from('profiles')
        .select('id, username, avatar_url')
        .eq('id', userId)
        .maybeSingle();

    if (error || !data || currentUser?.id !== userId) {
        if (error) console.error('Не удалось загрузить профиль:', error);
        return;
    }
    currentProfile = data;
    currentAvatarUrl = isSafeAvatarUrl(data.avatar_url) ? data.avatar_url : '';
    updateAuthUI();
    fillSettings();
}

function fillSettings() {
    if (!currentUser) return;
    fillAvatar(document.getElementById('settingsAvatar'), currentAvatarUrl, currentUsername());
    const name = document.getElementById('settingsUsername');
    const email = document.getElementById('settingsEmail');
    if (name) name.textContent = currentUsername();
    if (email) email.textContent = currentUser.email || '';
    document.getElementById('avatarRemove')?.classList.toggle('hidden', !currentAvatarUrl);

    // Ник: подставляем текущий, но не перебиваем то, что человек сейчас печатает
    const nick = document.getElementById('newNickname');
    if (nick && document.activeElement !== nick) nick.value = currentUsername();

    // Почта: текущая и (если есть) ожидающая подтверждения
    const currentEmail = document.getElementById('settingsEmailCurrent');
    if (currentEmail) currentEmail.textContent = currentUser.email || '';
    const pending = document.getElementById('settingsPendingEmail');
    if (pending) {
        const pendingEmail = currentUser.new_email;
        pending.textContent = pendingEmail ? `Ожидает подтверждения: ${pendingEmail}. Открой письмо и перейди по ссылке.` : '';
        pending.classList.toggle('hidden', !pendingEmail);
    }
}

function openSettings() {
    userMenu?.classList.add('hidden');
    if (!currentUser) return;
    resetSettingsForms();
    fillSettings();
    loadBannerForSettings();
    openModal(settingsModal);
}

function resetSettingsForms() {
    ['passwordForm', 'emailForm', 'nicknameForm'].forEach(id => document.getElementById(id)?.reset());
    document.querySelectorAll('.settings-section .password-wrapper input').forEach(input => { input.type = 'password'; });
    document.querySelectorAll('.settings-section .toggle-password').forEach(btn => { btn.style.color = ''; });
    ['avatarMessage', 'bannerMessage', 'nicknameMessage', 'emailMessage', 'passwordMessage'].forEach(id => setFormMessage(id, ''));
}

// Обрезаем фото до квадрата по центру и сжимаем в JPEG 256×256
function makeAvatarBlob(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();

        img.onload = () => {
            const side = Math.min(img.width, img.height);
            const sx = (img.width - side) / 2;
            const sy = (img.height - side) / 2;

            const canvas = document.createElement('canvas');
            canvas.width = AVATAR_SIZE;
            canvas.height = AVATAR_SIZE;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#0b1c24';
            ctx.fillRect(0, 0, AVATAR_SIZE, AVATAR_SIZE);
            ctx.drawImage(img, sx, sy, side, side, 0, 0, AVATAR_SIZE, AVATAR_SIZE);

            URL.revokeObjectURL(url);
            canvas.toBlob(
                blob => (blob ? resolve(blob) : reject(new Error('Не удалось обработать фото'))),
                'image/jpeg',
                0.85
            );
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Не удалось прочитать изображение'));
        };
        img.src = url;
    });
}

function avatarPathFromUrl(url) {
    return isSafeAvatarUrl(url) ? url.slice(AVATARS_URL_PREFIX.length) : '';
}

// Записываем ссылку в профиль. Бросает ошибку, если запись не обновилась.
async function saveAvatarUrl(url) {
    const { data, error } = await supabase
        .from('profiles')
        .update({ avatar_url: url })
        .eq('id', currentUser.id)
        .select('avatar_url');
    if (error) throw error;
    if (!data || data.length === 0) throw new Error('профиль не найден или нет прав на его изменение');
}

let avatarBusy = false;

async function setAvatar(file) {
    if (!supabase || !currentUser || avatarBusy) return;
    setFormMessage('avatarMessage', '');

    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
        setFormMessage('avatarMessage', 'Подходят только PNG, JPG и WEBP.');
        return;
    }
    if (file.size > MAX_AVATAR_SOURCE) {
        setFormMessage('avatarMessage', 'Фото больше 10 МБ. Выбери поменьше.');
        return;
    }

    avatarBusy = true;
    setFormMessage('avatarMessage', 'Загружаем фото…', 'info');
    try {
        const blob = await makeAvatarBlob(file);
        const path = `${currentUser.id}/${Date.now()}.jpg`; // каждое фото — новый файл, чтобы не мешал кеш браузера
        const { error: uploadError } = await supabase.storage
            .from(AVATARS_BUCKET)
            .upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
        if (uploadError) throw uploadError;

        const url = supabase.storage.from(AVATARS_BUCKET).getPublicUrl(path).data.publicUrl;
        await saveAvatarUrl(url);

        const oldPath = avatarPathFromUrl(currentAvatarUrl);
        currentAvatarUrl = url;
        if (currentProfile) currentProfile.avatar_url = url;
        updateAuthUI();
        fillSettings();
        setFormMessage('avatarMessage', 'Аватарка обновлена.', 'info');

        // Старый файл удаляем, чтобы не копились (если не получится — не страшно)
        if (oldPath) supabase.storage.from(AVATARS_BUCKET).remove([oldPath]).catch(() => {});
    } catch (err) {
        console.error('Ошибка загрузки аватарки:', err);
        setFormMessage('avatarMessage', `Не удалось загрузить аватарку: ${err.message || err}`);
    } finally {
        avatarBusy = false;
    }
}

async function removeAvatar() {
    if (!supabase || !currentUser || avatarBusy || !currentAvatarUrl) return;
    avatarBusy = true;
    setFormMessage('avatarMessage', '');
    try {
        const oldPath = avatarPathFromUrl(currentAvatarUrl);
        await saveAvatarUrl(null);
        currentAvatarUrl = '';
        if (currentProfile) currentProfile.avatar_url = null;
        updateAuthUI();
        fillSettings();
        setFormMessage('avatarMessage', 'Аватарка удалена.', 'info');
        if (oldPath) supabase.storage.from(AVATARS_BUCKET).remove([oldPath]).catch(() => {});
    } catch (err) {
        console.error('Ошибка удаления аватарки:', err);
        setFormMessage('avatarMessage', `Не удалось удалить аватарку: ${err.message || err}`);
    } finally {
        avatarBusy = false;
    }
}

document.getElementById('avatarInput')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = ''; // чтобы можно было выбрать тот же файл ещё раз
    if (file) await setAvatar(file);
});
document.getElementById('avatarRemove')?.addEventListener('click', removeAvatar);


// ---------- Фон профиля ----------

// Хранится в бакете avatars (папка пользователя), ссылка лежит в profiles.banner_url



const BANNER_WIDTH = 1600;

const BANNER_HEIGHT = 400;

let currentBannerUrl = '';

let bannerBusy = false;



// Обрезаем фото по центру до пропорций 4:1 и сжимаем в JPEG 1600×400

function makeBannerBlob(file) {

    return new Promise((resolve, reject) => {

        const url = URL.createObjectURL(file);

        const img = new Image();



        img.onload = () => {

            const ratio = BANNER_WIDTH / BANNER_HEIGHT;

            let sw = img.width;

            let sh = sw / ratio;

            if (sh > img.height) {

                sh = img.height;

                sw = sh * ratio;

            }

            const sx = (img.width - sw) / 2;

            const sy = (img.height - sh) / 2;



            const canvas = document.createElement('canvas');

            canvas.width = BANNER_WIDTH;

            canvas.height = BANNER_HEIGHT;

            const ctx = canvas.getContext('2d');

            ctx.fillStyle = '#0b1c24';

            ctx.fillRect(0, 0, BANNER_WIDTH, BANNER_HEIGHT);

            ctx.drawImage(img, sx, sy, sw, sh, 0, 0, BANNER_WIDTH, BANNER_HEIGHT);



            URL.revokeObjectURL(url);

            canvas.toBlob(

                blob => (blob ? resolve(blob) : reject(new Error('Не удалось обработать фото'))),

                'image/jpeg',

                0.85

            );

        };

        img.onerror = () => {

            URL.revokeObjectURL(url);

            reject(new Error('Не удалось прочитать изображение'));

        };

        img.src = url;

    });

}



function renderBannerPreview() {

    const preview = document.getElementById('bannerPreview');

    const remove = document.getElementById('bannerRemove');

    if (preview) {

        preview.style.backgroundImage = currentBannerUrl ? `url('${currentBannerUrl}')` : '';

        preview.classList.toggle('is-empty', !currentBannerUrl);

    }

    remove?.classList.toggle('hidden', !currentBannerUrl);

}



// Баннер не входит в данные, которые мы загружаем при входе, поэтому спрашиваем его при открытии настроек

async function loadBannerForSettings() {

    currentBannerUrl = '';

    renderBannerPreview();

    if (!supabase || !currentUser) return;

    try {

        const { data, error } = await supabase.from('profiles').select('banner_url').eq('id', currentUser.id).maybeSingle();

        if (!error && isSafeAvatarUrl(data?.banner_url)) currentBannerUrl = data.banner_url;

    } catch { /* колонки может ещё не быть: тогда фон просто не задан */ }

    renderBannerPreview();

}



async function saveBannerUrl(url) {

    const { data, error } = await supabase

        .from('profiles')

        .update({ banner_url: url })

        .eq('id', currentUser.id)

        .select('banner_url');

    if (error) {

        if (/banner_url|column|permission/i.test(error.message || '')) {

            throw new Error('в базе нет поля для фона. Запусти supabase-banner.sql в SQL Editor');

        }

        throw error;

    }

    if (!data || data.length === 0) throw new Error('профиль не найден или нет прав на его изменение');

}



// После смены фона страницу профиля нужно загрузить заново

function refreshProfileAfterBannerChange() {

    profileState.key = '';

    profileState.data = null;

    if (location.hash.startsWith('#user/')) renderProfileFromHash();

}



async function setBanner(file) {

    if (!supabase || !currentUser || bannerBusy) return;

    setFormMessage('bannerMessage', '');



    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {

        setFormMessage('bannerMessage', 'Подходят только PNG, JPG и WEBP.');

        return;

    }

    if (file.size > MAX_AVATAR_SOURCE) {

        setFormMessage('bannerMessage', 'Фото больше 10 МБ. Выбери поменьше.');

        return;

    }



    bannerBusy = true;

    setFormMessage('bannerMessage', 'Загружаем фон…', 'info');

    try {

        const blob = await makeBannerBlob(file);

        const path = `${currentUser.id}/banner-${Date.now()}.jpg`;

        const { error: uploadError } = await supabase.storage

            .from(AVATARS_BUCKET)

            .upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });

        if (uploadError) throw uploadError;



        const url = supabase.storage.from(AVATARS_BUCKET).getPublicUrl(path).data.publicUrl;

        await saveBannerUrl(url);



        const oldPath = avatarPathFromUrl(currentBannerUrl);

        currentBannerUrl = url;

        renderBannerPreview();

        setFormMessage('bannerMessage', 'Фон обновлён.', 'info');

        refreshProfileAfterBannerChange();



        if (oldPath) supabase.storage.from(AVATARS_BUCKET).remove([oldPath]).catch(() => {});

    } catch (err) {

        console.error('Ошибка загрузки фона:', err);

        setFormMessage('bannerMessage', `Не удалось загрузить фон: ${err.message || err}`);

    } finally {

        bannerBusy = false;

    }

}



async function removeBanner() {

    if (!supabase || !currentUser || bannerBusy || !currentBannerUrl) return;

    bannerBusy = true;

    setFormMessage('bannerMessage', '');

    try {

        const oldPath = avatarPathFromUrl(currentBannerUrl);

        await saveBannerUrl(null);

        currentBannerUrl = '';

        renderBannerPreview();

        setFormMessage('bannerMessage', 'Фон убран.', 'info');

        refreshProfileAfterBannerChange();

        if (oldPath) supabase.storage.from(AVATARS_BUCKET).remove([oldPath]).catch(() => {});

    } catch (err) {

        console.error('Ошибка удаления фона:', err);

        setFormMessage('bannerMessage', `Не удалось убрать фон: ${err.message || err}`);

    } finally {

        bannerBusy = false;

    }

}



document.getElementById('bannerInput')?.addEventListener('change', async (e) => {

    const file = e.target.files[0];

    e.target.value = '';

    if (file) await setBanner(file);

});

document.getElementById('bannerRemove')?.addEventListener('click', removeBanner);


// Смена пароля: сначала проверяем текущий пароль, потом ставим новый
document.getElementById('passwordForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setFormMessage('passwordMessage', '');
    if (!supabase || !currentUser) return;

    const current = document.getElementById('currentPassword').value;
    const next = document.getElementById('newPassword').value;
    const repeat = document.getElementById('newPassword2').value;

    const strong = next.length >= 8 && /[A-Za-zА-Яа-яЁё]/.test(next) && /\d/.test(next);
    if (!strong) {
        setFormMessage('passwordMessage', 'Новый пароль должен быть не короче 8 символов и содержать буквы и цифры.');
        return;
    }
    if (next !== repeat) {
        setFormMessage('passwordMessage', 'Новые пароли не совпадают.');
        return;
    }
    if (next === current) {
        setFormMessage('passwordMessage', 'Новый пароль совпадает с текущим. Придумай другой.');
        return;
    }

    const submitBtn = e.target.querySelector('button[type="submit"]');
    setButtonBusy(submitBtn, true, 'Меняем пароль…');
    try {
        const { error: checkError } = await supabase.auth.signInWithPassword({ email: currentUser.email, password: current });
        if (checkError) {
            setFormMessage('passwordMessage', checkError.code === 'invalid_credentials'
                ? 'Текущий пароль указан неверно.'
                : authErrorText(checkError));
            return;
        }

        const { error } = await supabase.auth.updateUser({ password: next });
        if (error) {
            setFormMessage('passwordMessage', authErrorText(error));
            return;
        }

        e.target.reset();
        setFormMessage('passwordMessage', 'Пароль изменён. В следующий раз входи с новым паролем.', 'info');
    } catch (err) {
        console.error('Ошибка смены пароля:', err);
        setFormMessage('passwordMessage', 'Не получилось сменить пароль. Попробуй ещё раз чуть позже.');
    } finally {
        setButtonBusy(submitBtn, false);
    }
});

// Новый ник → обновляем всё, что показано на странице (в базе авторов в модах и гайдах обновляет триггер)
function applyNewUsername(name) {
    if (currentProfile) currentProfile.username = name;
    // Имя в данных аккаунта тоже обновляем, чтобы оно совпадало везде (если не получится — не страшно)
    supabase?.auth.updateUser({ data: { username: name } }).catch(() => {});

    updateAuthUI();
    fillSettings();

    modsCache.forEach(mod => { if (mod.userId === currentUser.id) mod.author = name; });
    document.querySelectorAll('.mod-card').forEach(card => {
        const mod = modsCache.get(card.dataset.id);
        const author = card.querySelector('.author');
        if (mod && author && mod.userId === currentUser.id) author.textContent = name;
    });
    if (currentMod && currentMod.userId === currentUser.id) {
        currentMod.author = name;
        setTextById('widgetAuthor', name);
        const detailAuthor = document.getElementById('detailAuthor');
        if (detailAuthor) detailAuthor.textContent = name;
        const avatar = document.querySelector('.author-avatar');
        if (avatar) avatar.textContent = getInitials(name);
    }
    resetReviewsTab();   // отзывы подтянутся заново с новым ником
    invalidateGuides();  // и гайды тоже
}

document.getElementById('nicknameForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setFormMessage('nicknameMessage', '');
    if (!supabase || !currentUser) return;

    const next = document.getElementById('newNickname').value.trim();
    const current = currentUsername();

    if (!USERNAME_RE.test(next)) {
        setFormMessage('nicknameMessage', 'Ник: от 3 до 20 символов — буквы, цифры, «_» или «-».');
        return;
    }
    if (next === current) {
        setFormMessage('nicknameMessage', 'Это твой текущий ник. Введи новый.');
        return;
    }

    const submitBtn = e.target.querySelector('button[type="submit"]');
    setButtonBusy(submitBtn, true, 'Сохраняем…');
    try {
        // Свободен ли ник (смена только регистра своего ника допустима без проверки)
        if (next.toLowerCase() !== current.toLowerCase()) {
            const { data: free, error: freeError } = await supabase.rpc('username_available', { name: next });
            if (freeError) throw freeError;
            if (!free) {
                setFormMessage('nicknameMessage', 'Этот никнейм уже занят.');
                return;
            }
        }

        const { data, error } = await supabase
            .from('profiles')
            .update({ username: next })
            .eq('id', currentUser.id)
            .select('username');
        if (error) throw error;
        if (!data || data.length === 0) throw new Error('нет прав на изменение профиля — войди заново');

        applyNewUsername(next);
        setFormMessage('nicknameMessage', 'Ник изменён.', 'info');
    } catch (err) {
        console.error('Ошибка смены ника:', err);
        setFormMessage('nicknameMessage', err?.code === '23505'
            ? 'Этот никнейм уже занят.'
            : `Не удалось сменить ник: ${err.message || err}`);
    } finally {
        setButtonBusy(submitBtn, false);
    }
});

function emailChangeErrorText(error) {
    const text = String(error?.message || '').toLowerCase();
    switch (error?.code) {
        case 'email_exists':
        case 'user_already_exists':
            return 'Эта почта уже используется другим аккаунтом.';
        case 'over_email_send_rate_limit':
        case 'over_request_rate_limit':
            return 'Слишком много писем за короткое время. Подожди немного и попробуй снова.';
        case 'email_address_invalid':
            return 'Эта почта не подходит. Проверь адрес.';
        case 'email_address_not_authorized':
            return 'На этот адрес сейчас нельзя отправить письмо. Попробуй другую почту.';
        default:
            if (text.includes('sending')) return 'Не удалось отправить письмо с подтверждением. Попробуй чуть позже.';
            return authErrorText(error);
    }
}

document.getElementById('emailForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setFormMessage('emailMessage', '');
    if (!supabase || !currentUser) return;

    const next = document.getElementById('newEmail').value.trim();
    const password = document.getElementById('emailPassword').value;

    if (next.toLowerCase() === (currentUser.email || '').toLowerCase()) {
        setFormMessage('emailMessage', 'Это твоя текущая почта. Введи новую.');
        return;
    }
    if (currentUser.new_email && next.toLowerCase() === currentUser.new_email.toLowerCase()) {
        setFormMessage('emailMessage', 'Письмо на этот адрес уже отправлено. Проверь почту (и папку «Спам»).', 'info');
        return;
    }

    const submitBtn = e.target.querySelector('button[type="submit"]');
    setButtonBusy(submitBtn, true, 'Отправляем…');
    try {
        // Подтверждаем, что это хозяин аккаунта
        const { error: checkError } = await supabase.auth.signInWithPassword({ email: currentUser.email, password });
        if (checkError) {
            setFormMessage('emailMessage', checkError.code === 'invalid_credentials' ? 'Пароль указан неверно.' : authErrorText(checkError));
            return;
        }

        const { data, error } = await supabase.auth.updateUser(
            { email: next },
            { emailRedirectTo: `${location.origin}${location.pathname}` }
        );
        if (error) {
            setFormMessage('emailMessage', emailChangeErrorText(error));
            return;
        }

        e.target.reset();
        if (data?.user?.email && data.user.email.toLowerCase() === next.toLowerCase()) {
            setFormMessage('emailMessage', 'Почта изменена. Теперь входи с новым адресом.', 'info');
        } else {
            setFormMessage('emailMessage',
                `Мы отправили письмо со ссылкой подтверждения на ${next}. Возможно, подтверждение понадобится и на старой почте. ` +
                'Пока смена не подтверждена, для входа работает старая почта.', 'info');
        }
        if (data?.user) {
            currentUser = data.user;
            fillSettings();
        }
    } catch (err) {
        console.error('Ошибка смены почты:', err);
        setFormMessage('emailMessage', 'Не получилось сменить почту. Попробуй ещё раз чуть позже.');
    } finally {
        setButtonBusy(submitBtn, false);
    }
});

// ---------- Скачивание лаунчера ----------

const downloadBtn = document.getElementById('downloadLauncher');
downloadBtn?.addEventListener('click', () => {
    const originalText = downloadBtn.textContent;
    downloadBtn.textContent = 'Загрузка...';
    downloadBtn.style.opacity = '0.7';
    downloadBtn.style.pointerEvents = 'none';

    setTimeout(() => {
        const link = document.createElement('a');
        link.href = 'data:text/plain;charset=utf-8,Это тестовый файл лаунчера MODY.';
        link.download = 'ModHubLauncher.exe';
        link.click();

        downloadBtn.textContent = originalText;
        downloadBtn.style.opacity = '1';
        downloadBtn.style.pointerEvents = 'auto';
    }, 1000);
});

// ==========================================
// ИГРЫ: СЛАЙДЕР, СТРАНИЦА «ВСЕ ИГРЫ», SELECT'Ы
// ==========================================

function gameCardHtml(game) {
    const name = escapeHtml(game.name);
    return `<a href="#catalog" class="game-card" data-game="${name}">` +
           `<div class="game-card__img" style="background: ${game.color};"></div>` +
           `<span>${name}</span></a>`;
}

function renderGamesPage(query = '') {
    if (!gamesGrid) return;
    const q = query.trim().toLowerCase();
    const list = GAMES.filter(g => g.name.toLowerCase().includes(q));
    gamesGrid.innerHTML = list.map(gameCardHtml).join('');
    gamesEmpty?.classList.toggle('hidden', list.length > 0);
}

function populateGameSelects() {
    const options = GAMES.map(g => `<option value="${escapeHtml(g.name)}">${escapeHtml(g.name)}</option>`).join('');

    if (gamesSlider) gamesSlider.innerHTML = GAMES.map(gameCardHtml).join('');
    if (gameFilter) gameFilter.innerHTML = '<option value="">Все игры</option>' + options;

    const modGame = document.getElementById('modGame');
    if (modGame) modGame.innerHTML = '<option value="" disabled selected>Выбери игру</option>' + options;
}

gamesSearch?.addEventListener('input', () => renderGamesPage(gamesSearch.value));

// Клик по карточке игры (в слайдере или на странице «Все игры») → каталог, отфильтрованный по игре
document.addEventListener('click', (e) => {
    const card = e.target.closest('.game-card[data-game]');
    if (!card) return;
    e.preventDefault();
    openGameInCatalog(card.dataset.game);
});

function openGameInCatalog(name) {
    if (gameFilter) gameFilter.value = name;
    applyGameFilter();
    if (location.hash === '#catalog') route();
    else location.hash = '#catalog';
}

// ---------- Фильтр каталога (игра + поисковый запрос) ----------

let searchQuery = '';       // запрос, по которому сейчас отфильтрован каталог
let searchMode = 'text';    // 'text' — по словам, 'author' — точно по автору

// Приводим текст к виду для сравнения: без регистра, «ё» = «е»
function normalizeText(value) {
    return String(value ?? '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

function queryTokens(value) {
    return normalizeText(value).split(' ').filter(Boolean);
}

// Данные карточки мода, взятые из её HTML
function cardInfo(card) {
    const text = (selector) => card.querySelector(selector)?.textContent.trim() || '';
    return {
        id: card.dataset.id || '',
        title: text('h3'),
        description: text('.mod-card__content p'),
        game: text('.game'),
        category: text('.category'),
        author: text('.author')
    };
}

function matchesSearch(info) {
    if (!searchQuery) return true;
    if (searchMode === 'author') return normalizeText(info.author) === normalizeText(searchQuery);
    const hay = normalizeText([info.title, info.description, info.game, info.category, info.author].join(' '));
    return queryTokens(searchQuery).every(token => hay.includes(token));
}

// ---------- Каталог: вкладки, сортировка, страницы ----------
// Моды лежат в modsCache, а здесь только список id тех, что показываются в каталоге.

const CATALOG_PAGE_SIZE = 12;
const catalogIds = new Set();
let catalogTab = 'popular';   // 'popular' | 'new' | 'updated'
let catalogPage = 1;

function timeOf(value) {
    const t = Date.parse(value);
    return Number.isNaN(t) ? 0 : t;
}

const CATALOG_SORTS = {
    popular: (a, b) => b.downloads - a.downloads || b.ratingAvg - a.ratingAvg || timeOf(b.createdAt) - timeOf(a.createdAt),
    new: (a, b) => timeOf(b.createdAt) - timeOf(a.createdAt),
    updated: (a, b) => timeOf(b.updatedAt || b.createdAt) - timeOf(a.updatedAt || a.createdAt)
};

function catalogMods() {
    return [...catalogIds].map(id => modsCache.get(id)).filter(Boolean);
}

function updateCatalogTabs(total) {
    document.querySelectorAll('.catalog-tabs [data-tab]').forEach(tab => {
        const active = tab.dataset.tab === catalogTab;
        tab.classList.toggle('active', active);
        const count = tab.querySelector('.count');
        if (count) {
            count.textContent = active ? total.toLocaleString('ru-RU') : '';
            count.hidden = !active;
        }
    });
}

function renderCatalogPagination(pages) {
    const box = document.getElementById('catalogPagination');
    if (!box) return;
    if (pages <= 1) { box.innerHTML = ''; return; }

    const shown = [...new Set([1, pages, catalogPage - 1, catalogPage, catalogPage + 1])]
        .filter(n => n >= 1 && n <= pages)
        .sort((a, b) => a - b);
    const btn = (page, label, active = false) =>
        `<span class="page-btn${active ? ' active' : ''}" role="button" tabindex="0" data-page="${page}">${label}</span>`;

    let html = catalogPage > 1 ? btn(catalogPage - 1, '←') : '';
    let prev = 0;
    for (const n of shown) {
        if (n - prev > 1) html += '<span class="page-dots">...</span>';
        html += btn(n, n, n === catalogPage);
        prev = n;
    }
    if (catalogPage < pages) html += btn(catalogPage + 1, '→');
    box.innerHTML = html;
}

// Перерисовывает каталог: фильтр по игре и поиску → сортировка по вкладке → одна страница
function applyGameFilter({ resetPage = true } = {}) {
    if (!modsGrid) return;
    if (resetPage) catalogPage = 1;
    const game = gameFilter?.value || '';

    const filtered = catalogMods()
        .filter(mod => (!game || mod.game === game) && matchesSearch(mod))
        .sort(CATALOG_SORTS[catalogTab] || CATALOG_SORTS.popular);

    const pages = Math.max(1, Math.ceil(filtered.length / CATALOG_PAGE_SIZE));
    catalogPage = Math.min(Math.max(1, catalogPage), pages);
    const pageMods = filtered.slice((catalogPage - 1) * CATALOG_PAGE_SIZE, catalogPage * CATALOG_PAGE_SIZE);

    modsGrid.querySelectorAll('.mod-card').forEach(card => card.remove());
    modsGrid.insertAdjacentHTML('beforeend', pageMods.map(createModCard).join(''));
    paintFavorites();

    const visible = filtered.length;
    let empty = modsGrid.querySelector('.mods-empty');
    if (visible === 0) {
        if (!empty) {
            empty = document.createElement('div');
            empty.className = 'mods-empty';
            modsGrid.appendChild(empty);
        }
        const inGame = game ? ` в игре «${game}»` : '';
        if (searchQuery) {
            empty.textContent = searchMode === 'author'
                ? `У автора «${searchQuery}» пока нет модов${inGame}.`
                : `По запросу «${searchQuery}» ничего не найдено${inGame}.`;
        } else {
            empty.textContent = game
                ? `Для «${game}» пока нет модов. Стань первым — загрузи свой!`
                : 'Модов пока нет.';
        }
    } else {
        empty?.remove();
    }

    updateCatalogTabs(visible);
    renderCatalogPagination(pages);
    updateSearchStatus(visible);
}

document.querySelector('.catalog-tabs')?.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-tab]');
    if (!tab) return;
    e.preventDefault();
    if (!CATALOG_SORTS[tab.dataset.tab] || tab.dataset.tab === catalogTab) return;
    catalogTab = tab.dataset.tab;
    applyGameFilter();
});

function goToCatalogPage(page) {
    catalogPage = page;
    applyGameFilter({ resetPage: false });
    document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

const catalogPaginationBox = document.getElementById('catalogPagination');
catalogPaginationBox?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-page]');
    if (btn) goToCatalogPage(Number(btn.dataset.page));
});
catalogPaginationBox?.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' && e.key !== ' ') return;
    const btn = e.target.closest('[data-page]');
    if (!btn) return;
    e.preventDefault();
    goToCatalogPage(Number(btn.dataset.page));
});

// «Все моды»: сбрасываем игру и поиск и показываем каталог с начала
document.getElementById('catalogAllLink')?.addEventListener('click', (e) => {
    e.preventDefault();
    if (gameFilter) gameFilter.value = '';
    clearSearch(false);
    applyGameFilter();
    document.querySelector('#catalog .mods-layout')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
});

gameFilter?.addEventListener('change', () => applyGameFilter());

document.querySelector('.btn-reset')?.addEventListener('click', () => {
    if (gameFilter) gameFilter.value = '';
    clearSearch(false);
    applyGameFilter();
});

// ---------- «Страницы» (hash-роутинг: #games, #catalog, #home) ----------

function parseRoute() {
    const hash = location.hash;
    if (hash === '#games') return { view: 'games' };
    if (hash === '#my-works') return { view: 'myworks' };
    if (hash === '#guides') return { view: 'guides' };
    if (hash === '#my-guides') return { view: 'myguides' };
    if (hash === '#favorites') return { view: 'favorites' };
    if (hash === '#admin') return { view: 'admin' };
    if (hash.startsWith('#guide/')) return { view: 'guide', id: decodeURIComponent(hash.slice(7)) };
    if (hash.startsWith('#user/')) {
        const [name, tab = 'mods'] = hash.slice(6).split('/');
        let decoded = name;
        try { decoded = decodeURIComponent(name); } catch { /* оставляем как есть */ }
        if (decoded) return { view: 'profile', name: decoded, tab };
    }
    return { view: 'home', hash };
}

function route(isInitial = false) {
    const current = parseRoute();
    const views = { home: homeView, games: gamesView, myworks: myWorksView, guides: guidesView, myguides: myGuidesView, guide: guideView, favorites: favoritesView, profile: document.getElementById('profileView'), admin: document.getElementById('adminView') };
    Object.entries(views).forEach(([name, el]) => el?.classList.toggle('hidden', name !== current.view));

    const titles = {
        games: 'Все игры — MODY', myworks: 'Мои работы — MODY', guides: 'Гайды — MODY',
        myguides: 'Мои руководства — MODY', guide: 'Гайд — MODY', favorites: 'Избранное — MODY', admin: 'Админ-панель — MODY'
    };
    document.title = titles[current.view] || HOME_TITLE;
    if (current.view !== 'profile') profileState.key = ''; // при следующем заходе профиль загрузим заново

    if (current.view !== 'home') {
        window.scrollTo({ top: 0 });
        if (current.view === 'myworks') renderMyWorks();
        else if (current.view === 'guides') renderGuidesPage();
        else if (current.view === 'myguides') renderMyGuides();
        else if (current.view === 'guide') renderGuideReader(current.id);
        else if (current.view === 'favorites') renderFavorites();
        else if (current.view === 'profile') renderProfile(current.name, current.tab);
        else if (current.view === 'admin') renderAdmin();
    } else if (current.hash === '#catalog') {
        document.getElementById('catalog')?.scrollIntoView({ behavior: 'smooth' });
    } else if (!isInitial) {
        window.scrollTo({ top: 0 });
    }
}

window.addEventListener('hashchange', () => route());

// ==========================================
// ПОИСК (моды, авторы, игры)
// ==========================================
// Пока человек печатает — под строкой поиска появляются подсказки: моды, авторы и игры.
// Enter (или пункт «Показать все результаты») фильтрует весь каталог по запросу.

const searchBox = document.querySelector('.header__search');
const searchInput = searchBox?.querySelector('input');
let searchDropdown = null;
let searchEntries = []; // пункты выпадающего списка: { type, data, el }
let searchActive = -1;  // номер выбранного стрелками пункта

function modsWord(n) {
    const last = n % 10, lastTwo = n % 100;
    if (last === 1 && lastTwo !== 11) return 'мод';
    if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return 'мода';
    return 'модов';
}

// Подсвечиваем найденные слова (весь текст экранируется)
function highlight(text, tokens) {
    if (!tokens.length) return escapeHtml(text);
    const pattern = tokens.map(t => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
    return String(text)
        .split(new RegExp(`(${pattern})`, 'gi'))
        .map((part, i) => (i % 2 ? `<mark>${escapeHtml(part)}</mark>` : escapeHtml(part)))
        .join('');
}

// Индекс для поиска строим из всех модов каталога, а не только из тех, что видны на текущей странице
function getSearchIndex() {
    return catalogMods();
}

function scoreMod(mod, tokens) {
    const hay = normalizeText([mod.title, mod.description, mod.game, mod.category, mod.author].join(' '));
    if (!tokens.every(t => hay.includes(t))) return 0;
    const title = normalizeText(mod.title);
    return 1 + (tokens.every(t => title.includes(t)) ? 2 : 0) + (title.startsWith(tokens[0]) ? 3 : 0);
}

function buildSearchDropdown() {
    searchDropdown = document.createElement('div');
    searchDropdown.className = 'search-dropdown hidden';
    searchDropdown.setAttribute('role', 'listbox');
    // mousedown не должен забирать фокус у строки поиска
    searchDropdown.addEventListener('mousedown', (e) => e.preventDefault());
    searchBox.appendChild(searchDropdown);
}

function closeSearchDropdown() {
    searchDropdown?.classList.add('hidden');
    searchEntries = [];
    searchActive = -1;
}

function setSearchActive(index) {
    searchEntries.forEach((entry, i) => entry.el.classList.toggle('is-active', i === index));
    searchActive = index;
    searchEntries[index]?.el.scrollIntoView({ block: 'nearest' });
}

function renderSuggestions(value) {
    const tokens = queryTokens(value);
    if (!tokens.length) {
        closeSearchDropdown();
        return;
    }
    if (!searchDropdown) buildSearchDropdown();

    const index = getSearchIndex();

    // Моды
    const mods = index
        .map(mod => ({ mod, score: scoreMod(mod, tokens) }))
        .filter(x => x.score > 0)
        .sort((a, b) => b.score - a.score)
        .slice(0, 5)
        .map(x => x.mod);

    // Авторы (с количеством модов)
    const authorMap = new Map();
    index.forEach(mod => {
        if (!mod.author) return;
        const key = normalizeText(mod.author);
        const entry = authorMap.get(key) || { name: mod.author, count: 0 };
        entry.count++;
        authorMap.set(key, entry);
    });
    const authors = [...authorMap.entries()]
        .filter(([key]) => tokens.every(t => key.includes(t)))
        .map(([key, a]) => ({ ...a, starts: key.startsWith(tokens[0]) }))
        .sort((a, b) => Number(b.starts) - Number(a.starts) || b.count - a.count)
        .slice(0, 3);

    // Игры
    const games = GAMES.filter(g => tokens.every(t => normalizeText(g.name).includes(t))).slice(0, 3);

    searchDropdown.replaceChildren();
    searchEntries = [];

    const addGroup = (title) => {
        const h = document.createElement('div');
        h.className = 'search-group__title';
        h.textContent = title;
        searchDropdown.appendChild(h);
    };
    const addItem = (type, data, html, className = '') => {
        const el = document.createElement('button');
        el.type = 'button';
        el.className = `search-item ${className}`.trim();
        el.setAttribute('role', 'option');
        el.innerHTML = html;
        const entry = { type, data, el };
        el.addEventListener('click', () => selectSearchEntry(entry));
        el.addEventListener('mousemove', () => {
            const i = searchEntries.indexOf(entry);
            if (i !== searchActive) setSearchActive(i);
        });
        searchDropdown.appendChild(el);
        searchEntries.push(entry);
        return el;
    };

    if (mods.length) {
        addGroup('Моды');
        mods.forEach(mod => {
            const el = addItem('mod', mod, `
                <span class="search-item__thumb"></span>
                <span class="search-item__body">
                    <span class="search-item__title">${highlight(mod.title, tokens)}</span>
                    <span class="search-item__meta">${escapeHtml(mod.game)} · ${escapeHtml(mod.author)}</span>
                </span>`);
            const gradient = gameGradient(mod.game);
            const image = safeImages(mod)[0];
            el.querySelector('.search-item__thumb').style.background =
                image ? `url('${image}') center / cover no-repeat, ${gradient}` : gradient;
        });
    }

    if (authors.length) {
        addGroup('Авторы');
        authors.forEach(author => {
            addItem('author', author, `
                <span class="search-item__thumb search-item__thumb--round">${escapeHtml(getInitials(author.name))}</span>
                <span class="search-item__body">
                    <span class="search-item__title">${highlight(author.name, tokens)}</span>
                    <span class="search-item__meta">${author.count} ${modsWord(author.count)}</span>
                </span>`);
        });
    }

    if (games.length) {
        addGroup('Игры');
        games.forEach(game => {
            addItem('game', game, `
                <span class="search-item__thumb search-item__thumb--dot" style="background: ${game.color};"></span>
                <span class="search-item__body">
                    <span class="search-item__title">${highlight(game.name, tokens)}</span>
                    <span class="search-item__meta">Открыть моды для игры</span>
                </span>`);
        });
    }

    if (!searchEntries.length) {
        const empty = document.createElement('div');
        empty.className = 'search-empty';
        empty.textContent = `Ничего не найдено по запросу «${value.trim()}»`;
        searchDropdown.appendChild(empty);
    } else {
        addItem('all', value.trim(), `Показать все результаты по запросу «${escapeHtml(value.trim())}»`, 'search-item--all');
    }

    searchDropdown.classList.remove('hidden');
    searchActive = -1;
}

function goToCatalog() {
    if (location.hash === '#catalog') route();
    else location.hash = '#catalog';
}

// Полный поиск: фильтруем каталог по запросу
function runSearch(query, mode = 'text') {
    const q = query.trim();
    if (!q) {
        clearSearch();
        return;
    }
    searchQuery = q;
    searchMode = mode;
    if (searchInput) searchInput.value = q;
    if (gameFilter) gameFilter.value = '';
    closeSearchDropdown();
    searchInput?.blur();
    applyGameFilter();
    goToCatalog();
}

function clearSearch(apply = true) {
    searchQuery = '';
    searchMode = 'text';
    if (searchInput) searchInput.value = '';
    closeSearchDropdown();
    if (apply) applyGameFilter();
}

function selectSearchEntry(entry) {
    switch (entry.type) {
        case 'mod':
            closeSearchDropdown();
            searchInput?.blur();
            openModById(entry.data.id); // открывает страницу мода
            break;
        case 'author':
            runSearch(entry.data.name, 'author');
            break;
        case 'game':
            clearSearch(false);
            openGameInCatalog(entry.data.name);
            break;
        default:
            runSearch(entry.data);
    }
}

// Плашка над каталогом: «По запросу … найдено: N» + кнопка сброса
function updateSearchStatus(visible) {
    if (!modsGrid) return;
    let status = modsGrid.querySelector('.search-status');
    if (!searchQuery) {
        status?.remove();
        return;
    }
    if (!status) {
        status = document.createElement('div');
        status.className = 'search-status';
        status.innerHTML = '<span class="search-status__text"></span><button type="button" class="search-status__clear">Сбросить поиск</button>';
        status.querySelector('button').addEventListener('click', () => clearSearch());
    }
    status.querySelector('.search-status__text').textContent = searchMode === 'author'
        ? `Моды автора «${searchQuery}»: ${visible}`
        : `По запросу «${searchQuery}» найдено: ${visible}`;
    modsGrid.prepend(status);
}

if (searchInput) {
    searchInput.setAttribute('autocomplete', 'off');
    searchInput.setAttribute('aria-label', 'Поиск модов, авторов и игр');

    searchInput.addEventListener('input', () => {
        const value = searchInput.value;
        if (!value.trim() && searchQuery) {
            clearSearch(); // очистили строку — сбросили и фильтр каталога
            return;
        }
        renderSuggestions(value);
    });

    searchInput.addEventListener('focus', () => {
        if (searchInput.value.trim() && searchInput.value.trim() !== searchQuery) renderSuggestions(searchInput.value);
    });

    searchInput.addEventListener('keydown', (e) => {
        const open = searchDropdown && !searchDropdown.classList.contains('hidden') && searchEntries.length > 0;

        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            if (!open) return;
            e.preventDefault();
            const step = e.key === 'ArrowDown' ? 1 : -1;
            const next = (searchActive + step + searchEntries.length) % searchEntries.length;
            setSearchActive(next);
        } else if (e.key === 'Enter') {
            e.preventDefault();
            if (open && searchActive >= 0) selectSearchEntry(searchEntries[searchActive]);
            else runSearch(searchInput.value);
        } else if (e.key === 'Escape') {
            closeSearchDropdown();
        }
    });

    // Клик вне строки поиска закрывает подсказки
    document.addEventListener('click', (e) => {
        if (searchBox && !searchBox.contains(e.target)) closeSearchDropdown();
    });
}

// ==========================================
// АРХИВ МОДА (drag and drop)
// ==========================================

const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('modFileInput');
const fileNameDisplay = document.getElementById('fileNameDisplay');

function resetDropzone() {
    if (fileInput) fileInput.value = '';
    if (fileNameDisplay) {
        fileNameDisplay.textContent = DROPZONE_DEFAULT_HINT;
        fileNameDisplay.style.color = '';
    }
    const icon = dropzone?.querySelector('.dropzone-icon');
    if (icon) icon.style.display = '';
}

// Возвращает true, если файл подходит
function handleFileSelected(file) {
    const name = file.name.toLowerCase();
    if (!ALLOWED_EXT.some(ext => name.endsWith(ext))) {
        alert('Допустимы только архивы ZIP, RAR или 7Z.');
        resetDropzone();
        return false;
    }

    if (file.size > MAX_FILE_SIZE) {
        alert('Файл слишком большой! Максимум 50 МБ.');
        resetDropzone();
        return false;
    }

    fileNameDisplay.textContent = `${file.name} (${formatFileSize(file.size)})`;
    fileNameDisplay.style.color = 'var(--accent)';

    const icon = dropzone.querySelector('.dropzone-icon');
    if (icon) icon.style.display = 'none';
    return true;
}

if (dropzone && fileInput && fileNameDisplay) {
    bindDropzone(dropzone, (files) => {
        fileInput.files = files;
        handleFileSelected(files[0]);
    });

    fileInput.addEventListener('change', () => {
        if (fileInput.files.length > 0) handleFileSelected(fileInput.files[0]);
    });
}

// ==========================================
// ФОТО МОДА
// ==========================================

const imageDropzone = document.getElementById('imageDropzone');
const imageInput = document.getElementById('modImagesInput');
const imagePreviews = document.getElementById('imagePreviews');
const imageHint = document.getElementById('imageHint');

let selectedImages = []; // dataURL уже сжатых фото; первое — обложка

// Уменьшаем фото и переводим в JPEG, чтобы быстрее загружались и занимали меньше места
function compressImage(file) {
    return new Promise((resolve, reject) => {
        const url = URL.createObjectURL(file);
        const img = new Image();

        img.onload = () => {
            const scale = Math.min(1, IMAGE_MAX_SIDE / Math.max(img.width, img.height));
            const w = Math.max(1, Math.round(img.width * scale));
            const h = Math.max(1, Math.round(img.height * scale));

            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#0b1c24'; // фон под прозрачные PNG
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(img, 0, 0, w, h);

            URL.revokeObjectURL(url);
            resolve(canvas.toDataURL('image/jpeg', IMAGE_QUALITY));
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Не удалось прочитать изображение'));
        };
        img.src = url;
    });
}

function renderImagePreviews() {
    if (!imagePreviews) return;

    imagePreviews.innerHTML = selectedImages.map((src, i) => `
        <div class="image-preview${i === 0 ? ' is-cover' : ''}" style="background-image: url('${src}');">
            ${i === 0 ? '<span class="image-preview__badge">Обложка</span>' : ''}
            <button type="button" class="image-preview__remove" data-index="${i}" aria-label="Удалить фото">×</button>
        </div>
    `).join('');

    if (imageHint) {
        imageHint.textContent = selectedImages.length
            ? `Прикреплено: ${selectedImages.length} из ${MAX_IMAGES}. Первое фото — обложка.`
            : IMAGE_DEFAULT_HINT;
    }
}

async function addImages(fileList) {
    const files = Array.from(fileList); // копия: input.value ниже очистит исходный список
    if (imageInput) imageInput.value = '';

    const free = MAX_IMAGES - selectedImages.length;
    if (free <= 0) {
        alert(`Можно прикрепить не больше ${MAX_IMAGES} фото.`);
        return;
    }
    if (files.length > free) {
        alert(`Добавлены только первые ${free} из ${files.length} фото (максимум ${MAX_IMAGES}).`);
    }

    for (const file of files.slice(0, free)) {
        if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
            alert(`«${file.name}»: допустимы только PNG, JPG и WEBP.`);
            continue;
        }
        if (file.size > MAX_IMAGE_SIZE) {
            alert(`«${file.name}» больше 10 МБ.`);
            continue;
        }
        try {
            selectedImages.push(await compressImage(file));
        } catch {
            alert(`Не удалось прочитать «${file.name}».`);
        }
    }
    renderImagePreviews();
}

if (imageDropzone && imageInput) {
    bindDropzone(imageDropzone, addImages);
    imageInput.addEventListener('change', () => {
        if (imageInput.files.length > 0) addImages(imageInput.files);
    });
}

imagePreviews?.addEventListener('click', (e) => {
    const btn = e.target.closest('.image-preview__remove');
    if (!btn) return;
    selectedImages.splice(Number(btn.dataset.index), 1);
    renderImagePreviews();
});

// ==========================================
// КАРТОЧКИ МОДОВ И ЗАГРУЗКА
// ==========================================

function createModCard(mod) {
    const gradient = gameGradient(mod.game);
    const cover = safeImages(mod)[0];
    const bg = cover ? `url('${cover}') center / cover no-repeat, ${gradient}` : gradient;

    const game = escapeHtml(mod.game || 'Неизвестная игра');
    const category = escapeHtml(mod.category || 'Разное');
    const title = escapeHtml(mod.title || 'Без названия');
    const desc = escapeHtml(mod.description || 'Описание отсутствует.');
    const author = escapeHtml(mod.author || 'Гость');
    const id = escapeHtml(mod.id);

    return `
        <article class="mod-card" data-id="${id}" style="cursor: pointer;">
            <div class="mod-card__img" style="background: ${bg};">
                <span class="badge badge--accent">НОВИНКА</span>
                <button class="bookmark" type="button" aria-label="В избранное" title="В избранное"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z"></path></svg></button>
            </div>
            <div class="mod-card__content">
                <div class="mod-card__top">
                    <span class="game">${game}</span>
                    <span class="category">${category}</span>
                </div>
                <h3>${title}</h3>
                <p>${desc}</p>
                <div class="mod-card__footer">
                    <span class="author">${author}</span>
                    <div class="stats"><span>↓ ${formatCount(mod.downloads)}</span><span>★ ${formatRating(mod.ratingAvg)}</span></div>
                </div>
            </div>
        </article>
    `;
}

document.getElementById('uploadForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();

    if (!supabase) {
        alert('База данных не подключена: заполни js/config.js.');
        return;
    }
    if (!currentUser) {
        closeModal(uploadModal);
        requireLogin('Сессия закончилась. Войди снова, чтобы опубликовать мод.');
        return;
    }

    const form = e.target;
    const file = fileInput?.files[0];
    if (!file) {
        alert('Прикрепи архив мода.');
        return;
    }
    if (!handleFileSelected(file)) return;

    const submitBtn = form.querySelector('button[type="submit"]');
    const submitText = submitBtn?.textContent;
    if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Загружаем файл…';
    }

    const newMod = {
        id: crypto.randomUUID(),
        game: document.getElementById('modGame').value,
        title: document.getElementById('modTitle').value.trim(),
        description: document.getElementById('modDesc').value.trim(),
        category: document.getElementById('modCategory').value,
        version: document.getElementById('modVersion').value.trim() || '1.0.0',
        author: currentUsername(),
        fileName: file.name,
        fileSize: file.size,
        gameVersions: document.getElementById('modGameVersions')?.value.trim() || '',
        userId: currentUser.id
    };

    try {
        const saved = await createMod(newMod, selectedImages, file);
        modsCache.set(saved.id, saved);

        // Показываем свой мод: сбрасываем фильтр по игре и добавляем карточку в начало
        if (gameFilter) gameFilter.value = '';
        clearSearch(false);
        catalogIds.add(saved.id);
        catalogTab = 'new'; // новый мод сразу видно в начале списка
        applyGameFilter();

        form.reset();
        resetDropzone();
        selectedImages = [];
        renderImagePreviews();

        closeModal(uploadModal);
        if (location.hash === '#my-works') renderMyWorks();
        else (modsGrid?.closest('.section') || modsGrid)?.scrollIntoView({ behavior: 'smooth' });
    } catch (err) {
        console.error('Ошибка публикации мода:', err);
        const blockedHint = /row-level security/i.test(String(err.message || err))
            ? '\n\nЕсли аккаунт заблокирован администратором, загрузка модов для него закрыта.' : '';
        alert(`Не удалось опубликовать мод.\n\nПричина — ${err.message || err}${blockedHint}`);
    } finally {
        if (submitBtn) {
            submitBtn.disabled = false;
            submitBtn.textContent = submitText;
        }
    }
});

// Загрузка модов из базы при старте.
// Порядок и страницы каталога строит applyGameFilter.
async function renderSavedMods() {
    if (!modsGrid) return;

    if (!supabase) {
        showModsNotice('База данных не подключена: заполни js/config.js, чтобы моды сохранялись.');
        return;
    }

    showModsNotice('Загружаем моды…');
    try {
        const mods = await fetchMods();
        mods.forEach(mod => {
            modsCache.set(mod.id, mod);
            if (!mod.banned) catalogIds.add(mod.id);
        });
        showModsNotice('');
    } catch (err) {
        console.error('Ошибка загрузки модов:', err);
        showModsNotice('Не удалось загрузить моды. Обнови страницу или попробуй позже.');
    }
    applyGameFilter();
}

// ==========================================
// ДЕТАЛЬНАЯ СТРАНИЦА МОДА
// ==========================================

let currentGallery = [];

function getInitials(name) {
    const parts = String(name).trim().split(/\s+/).filter(Boolean);
    if (!parts.length) return '?';
    if (parts.length === 1) {
        const word = parts[0];
        const caps = word.match(/[A-ZА-Я]/g);
        return (caps && caps.length >= 2 ? caps.slice(0, 2).join('') : word.slice(0, 2)).toUpperCase();
    }
    return (parts[0][0] + parts[1][0]).toUpperCase();
}

function setMainImage(src) {
    const main = document.querySelector('.detail-gallery__main');
    if (main) main.style.background = `url('${src}') center / cover no-repeat`;
}

// Галерея: большое фото + превью. Без фото — градиент игры.
function setGallery(images, gradient) {
    const main = document.querySelector('.detail-gallery__main');
    const thumbs = document.querySelector('.detail-gallery__thumbs');
    if (!main || !thumbs) return;

    currentGallery = images;
    updateGalleryCount(0);

    if (images.length) {
        setMainImage(images[0]);
        thumbs.innerHTML = images.map((src, i) =>
            `<div class="thumb${i === 0 ? ' active' : ''}" data-index="${i}" style="background: url('${src}') center / cover no-repeat;"></div>`
        ).join('');
        thumbs.classList.toggle('hidden', images.length < 2);
    } else {
        main.style.background = gradient;
        thumbs.innerHTML = '';
        thumbs.classList.add('hidden');
    }
}

document.querySelector('.detail-gallery__thumbs')?.addEventListener('click', (e) => {
    const thumb = e.target.closest('.thumb');
    if (!thumb) return;
    const src = currentGallery[Number(thumb.dataset.index)];
    if (!src) return;

    setMainImage(src);
    updateGalleryCount(Number(thumb.dataset.index));
    document.querySelectorAll('.detail-gallery__thumbs .thumb').forEach(t => t.classList.toggle('active', t === thumb));
});

// Счётчик «2 / 4» на большом фото
function updateGalleryCount(index) {
    const el = document.getElementById('detailGalleryCount');
    if (!el) return;
    el.classList.toggle('hidden', currentGallery.length < 2);
    el.textContent = `${index + 1} / ${currentGallery.length}`;
}

function fillDetailModal(modData) {
    currentMod = modData;
    refreshDownloadUi();
    document.getElementById('detailTitle').textContent = modData.title;
    document.getElementById('detailBreadcrumbTitle').textContent = modData.title;
    setTextById('detailBreadcrumbGame', modData.game);
    setTextById('detailBreadcrumbCategory', modData.category);
    document.getElementById('detailDesc').textContent = modData.description;
    document.getElementById('detailGame').textContent = modData.game;
    document.getElementById('detailCategory').textContent = modData.category;
    document.getElementById('detailAuthor').textContent = modData.author;
    document.getElementById('detailVersion').textContent = modData.version;

    setTextById('widgetGame', modData.game);
    setTextById('widgetAuthor', modData.author);
    document.querySelectorAll('.mod-version-text').forEach(el => { el.textContent = modData.version; });

    const avatar = document.querySelector('.author-avatar');
    if (avatar) avatar.textContent = getInitials(modData.author);

    const statVals = document.querySelectorAll('.detail-stats .stat-val');
    if (statVals[0]) statVals[0].textContent = modData.downloads;
    if (statVals[1]) statVals[1].textContent = modData.rating;
    renderRatingStat(modData);
    resetReviewsTab();

    const sizeCell = document.getElementById('detailSize');
    if (sizeCell) {
        sizeCell.textContent = modData.fileSize ? formatFileSize(modData.fileSize) : '—';
    }

    const fileLabel = document.getElementById('fileItemLabel');
    if (fileLabel) fileLabel.textContent = `${modData.title} ${modData.version}`.trim();
    setTextById('detailDownloadSize', modData.fileSize ? ` · ${formatFileSize(modData.fileSize)}` : '');

    setGallery(modData.images, gameGradient(modData.game));
    fillDetailExtras(modData);
    renderFavoriteButton();
    renderReviewsTab(); // отзывы теперь на той же странице, а не на отдельной вкладке
}

// Делегирование: клик по любой карточке в сетке
function handleModGridClick(e) {
    // Закладка не открывает мод, а ставит / убирает избранное
    const bookmark = e.target.closest('.bookmark');
    if (bookmark) {
        e.stopPropagation();
        toggleFavoriteFromCard(bookmark.closest('.mod-card'));
        return;
    }

    const card = e.target.closest('.mod-card');
    if (!card) return;

    const modId = card.dataset.id;
    const saved = modId ? modsCache.get(modId) : null;

    let modData;
    if (saved) {
        modData = modToDetailData(saved);
    } else {
        // Захардкоженная карточка — берём данные из её HTML
        const stats = card.querySelectorAll('.stats span');
        modData = {
            title: card.querySelector('h3')?.textContent || 'Без названия',
            description: card.querySelector('p')?.textContent || 'Описание отсутствует.',
            game: card.querySelector('.game')?.textContent || 'Игра',
            category: card.querySelector('.category')?.textContent || 'Категория',
            author: card.querySelector('.author')?.textContent || 'Автор',
            version: '1.0.0',
            fileSize: 0,
            fileName: '',
            filePath: '',
            id: '',
            userId: '',
            gameVersions: '',
            fullDescription: '',
            installNotes: '',
            updatedAt: '',
            images: [],
            downloads: stats[0]?.textContent.replace('↓', '').trim() || '0',
            rating: stats[1]?.textContent.trim() || '★ 0.0'
        };
    }

    fillDetailModal(modData);
    resetDetailTabs();
    const box = modDetailModal?.querySelector('.modal__box--detail');
    if (box) box.scrollTop = 0;
    openModal(modDetailModal);
}

modsGrid?.addEventListener('click', handleModGridClick);
document.getElementById('myWorksGrid')?.addEventListener('click', handleModGridClick);
document.getElementById('favoritesGrid')?.addEventListener('click', handleModGridClick);

// ==========================================
// ПРОВЕРКА МОДОВ (VirusTotal)
// ==========================================
// Архив лежит в закрытом бакете, пока Edge Function scan-mod не проверит его на VirusTotal.
// Скачать можно только мод со статусом clean. Проверку запускает автор: после загрузки и из «Моих работ».

let scanChain = Promise.resolve(); // проверки идут по очереди: у бесплатного ключа VirusTotal лимит 4 запроса в минуту
const scanQueued = new Set();

function queueScan(modId) {
    if (!supabase || scanQueued.has(modId)) return;
    scanQueued.add(modId);
    scanChain = scanChain.then(() => runScan(modId)).finally(() => scanQueued.delete(modId));
}

async function runScan(modId) {
    for (let attempt = 0; attempt < 15; attempt++) {
        let wait = 30;
        try {
            const { data, error } = await supabase.functions.invoke('scan-mod', { body: { mod_id: modId } });
            if (error) throw error;
            if (data?.status) applyScanResult(modId, data);
            if (['clean', 'flagged', 'infected', 'error'].includes(data?.status)) return;
            wait = data?.retry_after || 20;
        } catch (err) {
            console.error('Проверка мода не удалась:', err);
        }
        await new Promise(resolve => setTimeout(resolve, wait * 1000));
    }
}

function applyScanResult(modId, result) {
    const fields = {
        scanStatus: result.status,
        scanDetections: result.detections ?? null,
        scanEngines: result.engines ?? null,
        sha256: result.sha256 || ''
    };
    const cached = modsCache.get(modId);
    if (cached) Object.assign(cached, fields);
    if (currentMod?.id === modId) {
        Object.assign(currentMod, fields);
        refreshDownloadUi();
    }
}

// Кнопки «Скачать» и подпись под ними зависят от статуса проверки
function refreshDownloadUi() {
    const mod = currentMod;
    if (!mod) return;
    const hasFile = !!mod.filePath;
    const status = mod.scanStatus || 'clean';
    const banned = mod.banned === true;
    const canDownload = !hasFile || (status === 'clean' && !banned);
    document.querySelectorAll('.js-download').forEach(btn => { btn.disabled = !canDownload; });

    renderDetailTiles(mod);

    const hint = document.querySelector('.download-hint');
    if (!hint) return;
    hint.className = 'download-hint';
    if (!hasFile) { hint.textContent = 'Для этого мода файл недоступен.'; return; }
    if (banned) {
        hint.classList.add('download-hint--infected');
        hint.textContent = `Мод заблокирован администратором${mod.banReason ? `: ${mod.banReason}` : '.'}`;
        return;
    }

    const report = /^[a-f0-9]{64}$/.test(mod.sha256 || '')
        ? ` <a href="https://www.virustotal.com/gui/file/${mod.sha256}" target="_blank" rel="noopener">Отчёт</a>`
        : '';
    const texts = {
        clean: `✓ Проверено на VirusTotal: угроз не найдено${mod.scanEngines ? ` (${mod.scanDetections || 0} из ${mod.scanEngines} движков)` : ''}.${report}`,
        pending: 'Файл ждёт проверки антивирусами. Скачать его можно будет после неё.',
        scanning: 'Файл проверяется антивирусами. Скачать его можно будет после проверки.',
        flagged: `Антивирусы сочли файл подозрительным, он ждёт ручной проверки.${report}`,
        infected: `В файле найдена угроза, скачивание заблокировано.${report}`,
        error: 'Не удалось проверить файл (например, архив с паролем). Скачивание недоступно.'
    };
    hint.classList.add(`download-hint--${status === 'pending' ? 'scanning' : status}`);
    hint.innerHTML = texts[status] || texts.error;
}

// ==========================================
// СКАЧИВАНИЕ МОДА
// ==========================================

let currentMod = null; // мод, открытый сейчас в детальном окне

async function downloadMod() {
    if (!currentMod?.filePath || !supabase) {
        alert('Для этого мода файл недоступен: это демо-карточка или архив не был загружен.');
        return;
    }
    if (currentMod.banned) {
        alert('Этот мод заблокирован администратором, скачать его нельзя.');
        return;
    }
    if (currentMod.scanStatus !== 'clean') {
        alert('Этот файл ещё не прошёл проверку антивирусом, скачать его пока нельзя.');
        return;
    }

    // Бакет закрыт: база выдаёт временную ссылку (на 60 секунд) только для проверенных модов.
    // download=имя заставляет сервер отдать файл как вложение с нормальным именем
    const { data, error } = await supabase.storage
        .from(FILES_BUCKET)
        .createSignedUrl(currentMod.filePath, 60, { download: currentMod.fileName || true });
    if (error || !data?.signedUrl) {
        console.error('Не удалось получить ссылку на файл:', error);
        alert('Не удалось получить ссылку на файл. Попробуй ещё раз чуть позже.');
        return;
    }

    const link = document.createElement('a');
    link.href = data.signedUrl;
    link.rel = 'noopener';
    document.body.appendChild(link);
    link.click();
    link.remove();

    trackDownload(currentMod); // скачивание не ждёт ответа базы
}

// Короткая запись числа: 999 → 999, 1250 → 1.3K, 15000 → 15K
function formatCount(value) {
    const n = Math.max(0, Math.floor(Number(value) || 0));
    if (n < 1000) return String(n);
    const short = n < 10000 ? (n / 1000).toFixed(1) : String(Math.round(n / 1000));
    return `${short.replace(/\.0$/, '')}K`;
}

// Анонимный ключ устройства: так база отличает одного гостя от другого, не зная, кто он.
// Вошедшего пользователя база определяет по аккаунту сама.
function getClientId() {
    try {
        let id = localStorage.getItem('mody_client_id');
        if (!id) {
            id = crypto.randomUUID();
            localStorage.setItem('mody_client_id', id);
        }
        return id;
    } catch {
        return '';
    }
}

// Новое число скачиваний → карточки, страница мода и кэш
function applyDownloadsToUi(modId, count) {
    const cached = modsCache.get(modId);
    if (cached) cached.downloads = count;

    document.querySelectorAll('.mod-card').forEach(card => {
        if (card.dataset.id !== modId) return;
        const first = card.querySelector('.stats span');
        if (first) first.textContent = `↓ ${formatCount(count)}`;
    });

    if (currentMod?.id === modId) {
        currentMod.downloads = formatCount(count);
        const statVal = document.querySelector('.detail-stats .stat-val');
        if (statVal) statVal.textContent = currentMod.downloads;
    }
}

// Сообщаем базе о скачивании: она засчитывает один раз на человека (аккаунт или устройство)
async function trackDownload(mod) {
    if (!supabase || !mod?.id) return;
    try {
        const { data, error } = await supabase.rpc('register_download', {
            p_mod_id: mod.id,
            p_client_id: getClientId()
        });
        if (error) throw error;
        if (typeof data === 'number') applyDownloadsToUi(mod.id, data);
    } catch (err) {
        console.error('Не удалось учесть скачивание:', err);
    }
}

document.querySelectorAll('.js-download').forEach(btn => btn.addEventListener('click', downloadMod));

// ==========================================
// РЕДАКТИРОВАНИЕ МОДА (только автор)
// ==========================================
// Права проверяет база (правило mods_update_own): чужой мод изменить нельзя, даже если подделать страницу.

const DEFAULT_DESCRIPTION_TEXT = 'Автор пока не добавил подробное описание.';
const DEFAULT_INSTALL_TEXT = 'Автор пока не добавил инструкцию. Обычно достаточно распаковать архив в папку с игрой.';

function isOwner(mod) {
    return !!(currentUser && mod?.userId && mod.userId === currentUser.id);
}

function formatDate(iso) {
    const date = new Date(iso);
    if (!iso || Number.isNaN(date.getTime())) return '';
    return date.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: 'numeric' });
}

// Поля мода → данные для страницы мода
function modToDetailData(mod) {
    return {
        id: mod.id,
        userId: mod.userId || '',
        title: mod.title || 'Без названия',
        description: mod.description || 'Описание отсутствует.',
        fullDescription: mod.fullDescription || '',
        installNotes: mod.installNotes || '',
        gameVersions: mod.gameVersions || '',
        game: mod.game || 'Игра',
        category: mod.category || 'Категория',
        author: mod.author || 'Автор',
        version: mod.version || '1.0.0',
        fileSize: mod.fileSize || 0,
        fileName: mod.fileName || '',
        filePath: mod.filePath || '',
        banned: mod.banned === true,
        banReason: mod.banReason || '',
        scanStatus: mod.scanStatus || 'clean',
        scanDetections: mod.scanDetections ?? null,
        scanEngines: mod.scanEngines ?? null,
        sha256: mod.sha256 || '',
        images: safeImages(mod),
        updatedAt: mod.updatedAt || mod.createdAt || '',
        downloads: formatCount(mod.downloads),
        ratingAvg: Number(mod.ratingAvg) || 0,
        ratingCount: mod.ratingCount || 0,
        rating: `★ ${formatRating(mod.ratingAvg)}`
    };
}

// Всё, что автор может менять и что показывается на странице мода
// Установка: если в тексте несколько строк, показываем их нумерованными шагами
function renderInstallSteps(el, text) {
    el.textContent = '';
    const lines = String(text || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    if (lines.length < 2) {
        const p = document.createElement('p');
        p.className = 'install-plain';
        p.textContent = lines[0] || '';
        el.appendChild(p);
        return;
    }
    lines.forEach((line, i) => {
        const row = document.createElement('div');
        row.className = 'install-step';
        const num = document.createElement('span');
        num.className = 'install-step__n';
        num.textContent = String(i + 1).padStart(2, '0');
        const body = document.createElement('span');
        body.textContent = line.replace(/^(\d+[.)]|[-•*])\s*/, '');
        row.append(num, body);
        el.appendChild(row);
    });
}

function renderDetailChips(modData) {
    const box = document.getElementById('detailChips');
    if (!box) return;
    const chips = [modData.category, modData.game, modData.version ? `v${modData.version}` : '', modData.gameVersions]
        .filter(Boolean);
    box.innerHTML = chips.map(chip => `<span>${escapeHtml(chip)}</span>`).join('');
}

// Три плитки в «Обзоре»: версия игры, размер и результат проверки файла
function renderDetailTiles(modData) {
    const box = document.getElementById('detailTiles');
    if (!box || !modData) return;
    const status = modData.scanStatus || 'clean';
    const scanText = !modData.filePath ? 'Файл недоступен' : ({
        clean: 'Проверен на VirusTotal',
        pending: 'Ждёт проверки',
        scanning: 'Проверяется',
        flagged: 'Нужна ручная проверка',
        infected: 'Найдена угроза',
        error: 'Проверить не удалось'
    }[status] || 'Неизвестно');
    const scanClass = modData.filePath ? ` detail-tile--${status}` : '';
    box.innerHTML = `
        <div class="detail-tile"><span class="detail-tile__label">Версия игры</span><b>${escapeHtml(modData.gameVersions || 'Не указана')}</b></div>
        <div class="detail-tile"><span class="detail-tile__label">Размер архива</span><b>${modData.fileSize ? escapeHtml(formatFileSize(modData.fileSize)) : '—'}</b></div>
        <div class="detail-tile${scanClass}"><span class="detail-tile__label">Проверка файла</span><b>${escapeHtml(scanText)}</b></div>`;
}

function fillDetailExtras(modData) {
    const gameVersions = modData.gameVersions || '';
    const detailVersions = document.getElementById('detailGameVersions');
    const widgetVersions = document.getElementById('widgetGameVersions');
    if (detailVersions) detailVersions.textContent = gameVersions || '—';
    if (widgetVersions) widgetVersions.textContent = gameVersions || 'Не указано';

    const description = document.getElementById('descriptionText');
    if (description) description.textContent = modData.fullDescription || modData.description || DEFAULT_DESCRIPTION_TEXT;

    const install = document.getElementById('installText');
    if (install) renderInstallSteps(install, modData.installNotes || DEFAULT_INSTALL_TEXT);

    const updated = formatDate(modData.updatedAt);
    const date = document.querySelector('.update-date');
    if (date) date.textContent = updated || 'Недавно';
    setTextById('detailUpdated', updated || '—');
    setTextById('overviewLead', modData.description || '');

    const ext = ((modData.fileName || '').match(/\.([a-z0-9]+)$/i)?.[1] || '').toUpperCase();
    setTextById('fileItemMeta', [ext, modData.fileSize ? formatFileSize(modData.fileSize) : '', updated].filter(Boolean).join(' · '));

    renderDetailChips(modData);
    renderDetailTiles(modData);

    // Кнопка «Редактировать» видна только автору
    document.getElementById('editModBtn')?.classList.toggle('hidden', !isOwner(modData));
}

// Обновляем карточку в каталоге после правки
function refreshModCard(mod) {
    // Карточка может быть и в каталоге, и на странице «Мои работы»
    document.querySelectorAll('.mod-card').forEach(card => {
        if (card.dataset.id !== mod.id) return;
        const title = card.querySelector('h3');
        const desc = card.querySelector('.mod-card__content p');
        const category = card.querySelector('.category');
        if (title) title.textContent = mod.title || 'Без названия';
        if (desc) desc.textContent = mod.description || 'Описание отсутствует.';
        if (category) category.textContent = mod.category || 'Разное';
    });
}

function openEditMod() {
    if (!currentMod || !isOwner(currentMod)) return;

    document.getElementById('editModGame').textContent = currentMod.game;
    document.getElementById('editTitle').value = currentMod.title;
    document.getElementById('editDesc').value = currentMod.description === 'Описание отсутствует.' ? '' : currentMod.description;
    document.getElementById('editFullDesc').value = currentMod.fullDescription || '';
    document.getElementById('editVersion').value = currentMod.version;
    document.getElementById('editGameVersions').value = currentMod.gameVersions || '';
    document.getElementById('editInstall').value = currentMod.installNotes || '';

    // Если категории мода нет в списке (например, старая), добавляем её, чтобы не потерять
    const category = document.getElementById('editCategory');
    if (currentMod.category && ![...category.options].some(o => o.value === currentMod.category)) {
        category.add(new Option(currentMod.category, currentMod.category));
    }
    category.value = currentMod.category;

    setFormMessage('editModMessage', '');
    openModal(editModModal);
}

document.getElementById('editModBtn')?.addEventListener('click', openEditMod);

document.getElementById('editModForm')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    setFormMessage('editModMessage', '');

    if (!supabase || !currentUser || !currentMod || !isOwner(currentMod)) {
        setFormMessage('editModMessage', 'Редактировать мод может только его автор. Войди в свой аккаунт.');
        return;
    }

    const value = (id) => document.getElementById(id).value.trim();
    const orNull = (text) => text || null;

    const changes = {
        title: value('editTitle'),
        description: value('editDesc'),
        full_description: orNull(value('editFullDesc')),
        category: document.getElementById('editCategory').value,
        version: value('editVersion') || '1.0.0',
        game_versions: orNull(value('editGameVersions')),
        install_notes: orNull(value('editInstall'))
    };
    if (!changes.title) {
        setFormMessage('editModMessage', 'Укажи название мода.');
        return;
    }

    const submitBtn = e.target.querySelector('button[type="submit"]');
    setButtonBusy(submitBtn, true, 'Сохраняем…');
    try {
        const { data, error } = await supabase
            .from('mods')
            .update(changes)
            .eq('id', currentMod.id)
            .select('*');
        if (error) throw error;
        // Если правило доступа не пустило, ошибки нет, но и строк не вернулось
        if (!data || data.length === 0) throw new Error('нет прав на изменение этого мода — войди в аккаунт заново');

        const updated = rowToMod(data[0]);
        modsCache.set(updated.id, updated);
        refreshModCard(updated);
        fillDetailModal(modToDetailData(updated));
        applyGameFilter({ resetPage: false });
        closeModal(editModModal);
    } catch (err) {
        console.error('Ошибка сохранения мода:', err);
        setFormMessage('editModMessage', `Не удалось сохранить изменения: ${err.message || err}`);
    } finally {
        setButtonBusy(submitBtn, false);
    }
});

// ==========================================
// МОИ РАБОТЫ (страница #my-works)
// ==========================================
// Показывает все моды, которые загрузил вошедший пользователь. Открыть мод и отредактировать его
// можно так же, как в каталоге: клик по карточке → «Редактировать мод».

const myWorksView = document.getElementById('myWorksView');
const myWorksGrid = document.getElementById('myWorksGrid');
const myWorksStatus = document.getElementById('myWorksStatus');
const myWorksSubtitle = document.getElementById('myWorksSubtitle');
const myWorksLogin = document.getElementById('myWorksLogin');
let myWorksRequest = 0; // номер последнего запроса — чтобы старый ответ не затёр новый

function setMyWorksState(text, { showLogin = false } = {}) {
    if (!myWorksGrid) return;
    myWorksGrid.replaceChildren();
    if (myWorksStatus) {
        myWorksStatus.textContent = text;
        myWorksStatus.classList.toggle('hidden', !text);
    }
    myWorksLogin?.classList.toggle('hidden', !showLogin);
    if (myWorksSubtitle) myWorksSubtitle.textContent = 'Все моды, которые ты опубликовал.';
}

async function renderMyWorks() {
    if (!myWorksGrid) return;

    if (!supabase) {
        setMyWorksState('База данных не подключена: заполни js/config.js.');
        return;
    }
    // Пока неизвестно, вошёл ли пользователь, ждём (после ответа сессии список перерисуется сам)
    if (!authReady) {
        setMyWorksState('Загружаем…');
        return;
    }
    if (!currentUser) {
        setMyWorksState('Войди в аккаунт, чтобы увидеть свои работы.', { showLogin: true });
        return;
    }

    const requestId = ++myWorksRequest;
    setMyWorksState('Загружаем твои моды…');
    try {
        const { data, error } = await supabase
            .from('mods')
            .select('*')
            .eq('user_id', currentUser.id)
            .order('created_at', { ascending: false });
        if (error) throw error;
        if (requestId !== myWorksRequest) return; // пришёл более новый запрос

        const mods = data.map(rowToMod);
        mods.forEach(mod => modsCache.set(mod.id, mod));

        if (!mods.length) {
            setMyWorksState('Ты ещё не загрузил ни одного мода. Нажми «Загрузить мод», чтобы опубликовать первый.');
            return;
        }
        myWorksGrid.innerHTML = mods.map(mod => createModCard(mod)).join('');
        paintFavorites();
        // Моды, которые ещё не проверены (загружены раньше или проверка не дошла до конца), отправляем на проверку
        mods.filter(m => m.filePath && ['pending', 'scanning'].includes(m.scanStatus)).forEach(m => queueScan(m.id));
        myWorksStatus?.classList.add('hidden');
        if (myWorksSubtitle) {
            myWorksSubtitle.textContent = `Всего: ${mods.length} ${modsWord(mods.length)}. Нажми на мод, чтобы открыть его и отредактировать.`;
        }
    } catch (err) {
        if (requestId !== myWorksRequest) return;
        console.error('Ошибка загрузки моих модов:', err);
        setMyWorksState('Не удалось загрузить твои моды. Обнови страницу или попробуй позже.');
    }
}

function openMyWorks() {
    userMenu?.classList.add('hidden');
    if (location.hash === '#my-works') route();
    else location.hash = '#my-works';
}

myWorksLogin?.addEventListener('click', () => requireLogin('Войди, чтобы увидеть свои работы.'));
document.getElementById('myWorksUpload')?.addEventListener('click', () => uploadBtn?.click());

// ==========================================
// ОТЗЫВЫ И ОЦЕНКИ (вкладка «Отзывы» на странице мода)
// ==========================================
// Один пользователь — один отзыв на мод (его можно изменить или удалить). Свой мод оценивать нельзя.
// Средняя оценка и число оценок считает база (триггер) — сайт только показывает.

const REVIEWS_PAGE_SIZE = 10;
const REVIEW_MAX_LENGTH = 2000;
const RATING_LABELS = ['', 'Ужасно', 'Плохо', 'Нормально', 'Хорошо', 'Отлично'];

let reviewsState = { modId: '', list: [], status: 'idle', shown: REVIEWS_PAGE_SIZE }; // status: idle | loading | ready | error
const reviewDraft = { key: '', rating: 0, body: '' }; // черновик формы; key — для какого отзыва он создан

function plural(n, one, few, many) {
    const last = n % 10, lastTwo = n % 100;
    if (last === 1 && lastTwo !== 11) return one;
    if (last >= 2 && last <= 4 && (lastTwo < 12 || lastTwo > 14)) return few;
    return many;
}

function formatRating(value) {
    return (Number(value) || 0).toFixed(1);
}

// Пять звёзд, закрашенных на value из 5 (можно дробно: 3.7)
function starsHtml(value) {
    const percent = Math.max(0, Math.min(100, ((Number(value) || 0) / 5) * 100));
    return `<span class="stars" role="img" aria-label="Оценка ${formatRating(value)} из 5">` +
           `<span class="stars__base">★★★★★</span>` +
           `<span class="stars__fill" style="width: ${percent}%">★★★★★</span></span>`;
}

function myReview() {
    if (!currentUser) return null;
    return reviewsState.list.find(r => r.user_id === currentUser.id) || null;
}

// Черновик пересоздаётся, когда меняется мод, пользователь или его сохранённый отзыв
function syncDraft() {
    const mine = myReview();
    const key = `${reviewsState.modId}|${currentUser?.id || ''}|${mine?.id || ''}`;
    if (reviewDraft.key === key) return;
    reviewDraft.key = key;
    reviewDraft.rating = mine?.rating || 0;
    reviewDraft.body = mine?.body || '';
}

// Рейтинг в верхней части страницы мода и в названии вкладки
function renderRatingStat(modData) {
    const count = modData.ratingCount || 0;
    const statVals = document.querySelectorAll('.detail-stats .stat-val');
    const statLabels = document.querySelectorAll('.detail-stats .stat-label');
    if (statVals[1]) statVals[1].textContent = modData.rating;
    if (statLabels[1]) statLabels[1].textContent = count ? `Рейтинг · ${count}` : 'Рейтинг';
    const tab = document.querySelector('.detail-tabs a[data-tab="reviews"]');
    if (tab) tab.textContent = count ? `Отзывы (${count})` : 'Отзывы';
}

// Новая средняя оценка → обновляем карточки, страницу мода и кэш
function applyRatingToUi(modId, avg, count) {
    const cached = modsCache.get(modId);
    if (cached) {
        cached.ratingAvg = avg;
        cached.ratingCount = count;
    }
    document.querySelectorAll('.mod-card').forEach(card => {
        if (card.dataset.id !== modId) return;
        const spans = card.querySelectorAll('.stats span');
        if (spans[1]) spans[1].textContent = `★ ${formatRating(avg)}`;
    });
    if (currentMod?.id === modId) {
        currentMod.ratingAvg = avg;
        currentMod.ratingCount = count;
        currentMod.rating = `★ ${formatRating(avg)}`;
        renderRatingStat(currentMod);
    }
}

function reviewsRoot() {
    return document.getElementById('reviewsRoot');
}

function resetReviewsTab() {
    reviewsState = { modId: '', list: [], status: 'idle', shown: REVIEWS_PAGE_SIZE };
    const root = reviewsRoot();
    if (root) root.innerHTML = '';
}

async function fetchReviews(modId) {
    const { data, error } = await supabase
        .from('reviews')
        .select('id, user_id, rating, body, created_at, updated_at, profiles(username, avatar_url)')
        .eq('mod_id', modId)
        .order('created_at', { ascending: false })
        .limit(200);
    if (error) throw error;
    return data;
}

// Открываем вкладку «Отзывы»: загружаем отзывы мода (или показываем уже загруженные)
async function renderReviewsTab() {
    const root = reviewsRoot();
    if (!root || !currentMod) return;

    if (!currentMod.id || !supabase) {
        root.innerHTML = '<h2 class="detail-h2">Отзывы</h2><div class="review-note">Отзывы доступны у модов, которые опубликованы на сайте.</div>';
        return;
    }
    if (reviewsState.modId === currentMod.id && reviewsState.status === 'ready') {
        renderReviews();
        return;
    }

    const modId = currentMod.id;
    reviewsState = { modId, list: [], status: 'loading', shown: REVIEWS_PAGE_SIZE };
    root.innerHTML = '<h2 class="detail-h2">Отзывы</h2><div class="review-note">Загружаем отзывы…</div>';

    try {
        const list = await fetchReviews(modId);
        if (currentMod?.id !== modId) return; // пользователь уже открыл другой мод
        reviewsState.list = list;
        reviewsState.status = 'ready';
        renderReviews();
    } catch (err) {
        if (currentMod?.id !== modId) return;
        console.error('Ошибка загрузки отзывов:', err);
        reviewsState.status = 'error';
        root.innerHTML = '<h2 class="detail-h2">Отзывы</h2><div class="review-note">Не удалось загрузить отзывы.</div>' +
                         '<button type="button" class="btn btn--outline" data-review-retry>Попробовать снова</button>';
    }
}

// Если вкладка «Отзывы» открыта прямо сейчас — перерисовываем (например, после входа)
function renderReviewsIfOpen() {
    const open = modDetailModal?.classList.contains('is-open');
    if (open) renderReviews();
}

function renderReviews() {
    const root = reviewsRoot();
    if (!root || !currentMod?.id) return;
    syncDraft();

    const list = reviewsState.list;
    const mine = myReview();
    const avg = Number(currentMod.ratingAvg) || 0;
    const total = currentMod.ratingCount || list.length;

    // --- сводка: средняя оценка и распределение по звёздам ---
    const counts = [0, 0, 0, 0, 0, 0];
    list.forEach(r => { counts[r.rating]++; });
    const bars = [5, 4, 3, 2, 1].map(star => {
        const share = list.length ? Math.round((counts[star] / list.length) * 100) : 0;
        return `<div class="rating-bar"><span class="rating-bar__label">${star} ★</span>` +
               `<span class="rating-bar__track"><span class="rating-bar__fill" style="width: ${share}%"></span></span>` +
               `<span class="rating-bar__count">${counts[star]}</span></div>`;
    }).join('');

    const summary = `
        <div class="reviews-summary">
            <div class="reviews-summary__score">
                <div class="reviews-summary__value">${total ? formatRating(avg) : '—'}</div>
                ${starsHtml(avg)}
                <div class="reviews-summary__count">${total ? `${total} ${plural(total, 'оценка', 'оценки', 'оценок')}` : 'Пока нет оценок'}</div>
            </div>
            <div class="reviews-summary__bars">${bars}</div>
        </div>`;

    // --- форма / приглашение войти ---
    let formBlock;
    if (!currentUser) {
        formBlock = `<div class="review-box"><p class="review-note">Войди в аккаунт, чтобы оставить отзыв и оценку.</p>
                     <button type="button" class="btn btn--primary" data-review-login>Войти</button></div>`;
    } else if (isOwner(currentMod)) {
        formBlock = '<div class="review-box"><p class="review-note">Автор не может оценивать свой мод.</p></div>';
    } else {
        const stars = [1, 2, 3, 4, 5].map(n =>
            `<button type="button" class="star-btn${n <= reviewDraft.rating ? ' is-on' : ''}" data-star="${n}" ` +
            `aria-label="${n} из 5 — ${RATING_LABELS[n]}" aria-pressed="${n === reviewDraft.rating}">★</button>`
        ).join('');
        formBlock = `
            <form class="review-box review-form" id="reviewForm">
                <h3 class="review-form__title">${mine ? 'Твой отзыв' : 'Оставить отзыв'}</h3>
                <div class="star-picker">
                    <div class="star-picker__stars">${stars}</div>
                    <span class="star-picker__label">${RATING_LABELS[reviewDraft.rating] || 'Выбери оценку'}</span>
                </div>
                <textarea id="reviewBody" rows="4" maxlength="${REVIEW_MAX_LENGTH}"
                    placeholder="Расскажи, как работает мод (необязательно)"></textarea>
                <p class="form-message hidden" id="reviewMessage" role="alert"></p>
                <div class="review-form__actions">
                    <button type="submit" class="btn btn--primary">${mine ? 'Сохранить изменения' : 'Отправить отзыв'}</button>
                    ${mine ? '<button type="button" class="btn btn--outline" data-review-delete>Удалить отзыв</button>' : ''}
                </div>
            </form>`;
    }

    // --- список отзывов (свой — первым) ---
    const ordered = mine ? [mine, ...list.filter(r => r !== mine)] : list;
    const visible = ordered.slice(0, reviewsState.shown);
    const items = visible.map((r, i) => {
        const name = r.profiles?.username || 'Пользователь';
        const date = new Date(r.created_at).toLocaleDateString('ru-RU');
        return `
            <article class="review${r === mine ? ' is-mine' : ''}">
                <div class="avatar review__avatar" data-index="${i}"></div>
                <div class="review__main">
                    <div class="review__head">
                        <span class="review__name">${escapeHtml(name)}</span>
                        ${r === mine ? '<span class="review__badge">Твой отзыв</span>' : ''}
                        ${starsHtml(r.rating)}
                        <span class="review__date">${date}${r.updated_at ? ' · изменён' : ''}</span>
                    </div>
                    ${r.body ? `<p class="review__text">${escapeHtml(r.body)}</p>` : ''}
                </div>
            </article>`;
    }).join('');

    const rest = ordered.length - visible.length;
    root.innerHTML = `
        <h2 class="detail-h2">Отзывы${list.length ? ` (${list.length})` : ''}</h2>
        ${summary}
        ${formBlock}
        <div class="review-list">${items || '<p class="review-note">Пока нет отзывов. Стань первым!</p>'}</div>
        ${rest > 0 ? `<button type="button" class="btn btn--outline review-more" data-review-more>Показать ещё (${rest})</button>` : ''}`;

    // Текст отзыва и аватарки ставим через DOM (без innerHTML)
    const body = document.getElementById('reviewBody');
    if (body) body.value = reviewDraft.body;
    root.querySelectorAll('.review__avatar').forEach(el => {
        const r = visible[Number(el.dataset.index)];
        fillAvatar(el, r.profiles?.avatar_url, r.profiles?.username || 'Пользователь');
    });
}

function reviewErrorText(err) {
    const text = String(err?.message || err || '');
    if (/row-level security|42501/i.test(text)) return 'Не получилось: нужно войти заново, и нельзя оценивать свой мод.';
    return `Не удалось сохранить отзыв: ${text}`;
}

// После любого изменения: перечитываем отзывы и среднюю оценку мода
async function afterReviewChange() {
    const modId = currentMod?.id;
    if (!modId) return;
    const [list, ratingResult] = await Promise.all([
        fetchReviews(modId),
        supabase.from('mods').select('rating_avg, rating_count').eq('id', modId).maybeSingle()
    ]);
    if (currentMod?.id !== modId) return;

    reviewsState.list = list;
    reviewsState.status = 'ready';
    reviewDraft.key = ''; // черновик заново возьмётся из сохранённого отзыва
    if (ratingResult.data) {
        applyRatingToUi(modId, Number(ratingResult.data.rating_avg) || 0, ratingResult.data.rating_count || 0);
    }
    renderReviews();
}

async function submitReview(form) {
    if (!supabase || !currentUser || !currentMod?.id) return;
    setFormMessage('reviewMessage', '');

    if (!reviewDraft.rating) {
        setFormMessage('reviewMessage', 'Выбери оценку от 1 до 5 звёзд.');
        return;
    }
    const body = document.getElementById('reviewBody').value.trim();
    const mine = myReview();

    const submitBtn = form.querySelector('button[type="submit"]');
    setButtonBusy(submitBtn, true, 'Сохраняем…');
    try {
        if (mine) {
            const { data, error } = await supabase
                .from('reviews')
                .update({ rating: reviewDraft.rating, body })
                .eq('id', mine.id)
                .select('id');
            if (error) throw error;
            if (!data || data.length === 0) throw new Error('нет прав на изменение этого отзыва');
        } else {
            const { error } = await supabase
                .from('reviews')
                .insert({ mod_id: currentMod.id, rating: reviewDraft.rating, body });
            if (error && error.code !== '23505') throw error; // 23505 — отзыв уже есть: просто перечитаем
        }
        await afterReviewChange();
    } catch (err) {
        console.error('Ошибка отправки отзыва:', err);
        setFormMessage('reviewMessage', reviewErrorText(err));
        setButtonBusy(submitBtn, false);
    }
}

async function deleteReview() {
    const mine = myReview();
    if (!supabase || !mine) return;
    if (!confirm('Удалить твой отзыв?')) return;

    try {
        const { data, error } = await supabase.from('reviews').delete().eq('id', mine.id).select('id');
        if (error) throw error;
        if (!data || data.length === 0) throw new Error('нет прав на удаление этого отзыва');
        await afterReviewChange();
    } catch (err) {
        console.error('Ошибка удаления отзыва:', err);
        setFormMessage('reviewMessage', reviewErrorText(err));
    }
}

// Подсветка звёзд при наведении и выборе (без перерисовки всей вкладки)
function paintStars(upTo) {
    document.querySelectorAll('#reviewForm .star-btn').forEach(btn => {
        btn.classList.toggle('is-on', Number(btn.dataset.star) <= upTo);
    });
    const label = document.querySelector('#reviewForm .star-picker__label');
    if (label) label.textContent = RATING_LABELS[upTo] || 'Выбери оценку';
}

const reviewsRootEl = reviewsRoot();
if (reviewsRootEl) {
    reviewsRootEl.addEventListener('click', (e) => {
        const star = e.target.closest('[data-star]');
        if (star) {
            reviewDraft.rating = Number(star.dataset.star);
            star.setAttribute('aria-pressed', 'true');
            paintStars(reviewDraft.rating);
            return;
        }
        if (e.target.closest('[data-review-login]')) {
            requireLogin('Войди, чтобы оставить отзыв.');
        } else if (e.target.closest('[data-review-delete]')) {
            deleteReview();
        } else if (e.target.closest('[data-review-more]')) {
            reviewsState.shown += REVIEWS_PAGE_SIZE;
            renderReviews();
        } else if (e.target.closest('[data-review-retry]')) {
            reviewsState.status = 'idle';
            renderReviewsTab();
        }
    });

    reviewsRootEl.addEventListener('mouseover', (e) => {
        const star = e.target.closest('[data-star]');
        if (star) paintStars(Number(star.dataset.star));
    });
    reviewsRootEl.addEventListener('mouseout', (e) => {
        if (e.target.closest('[data-star]')) paintStars(reviewDraft.rating);
    });

    reviewsRootEl.addEventListener('input', (e) => {
        if (e.target.id === 'reviewBody') reviewDraft.body = e.target.value;
    });

    reviewsRootEl.addEventListener('submit', (e) => {
        if (e.target.id !== 'reviewForm') return;
        e.preventDefault();
        submitReview(e.target);
    });
}

// ==========================================
// ГАЙДЫ (чтение, написание, «Мои руководства»)
// ==========================================
// Гайд — это статья в простой разметке (заголовки, списки, ссылки, код). Автор может сохранить черновик
// и опубликовать позже. Права проверяет база: опубликованные гайды видят все, черновики — только автор.

const GUIDE_LIST_COLUMNS = 'id, user_id, title, summary, game, cover_url, author, status, created_at, updated_at, published_at';
const GUIDE_COVERS_BUCKET = 'guide-covers';
const GUIDE_COVERS_URL_PREFIX = `${SUPABASE_URL}/storage/v1/object/public/${GUIDE_COVERS_BUCKET}/`;
const GUIDE_MIN_BODY = 100;      // минимум символов для публикации
const GUIDES_PAGE_STEP = 12;

const guidesView = document.getElementById('guidesView');
const myGuidesView = document.getElementById('myGuidesView');
const guideView = document.getElementById('guideView');
const guideEditorModal = document.getElementById('guideEditorModal');

// ---------- Безопасная разметка ----------
// Весь текст сначала экранируется, и только потом превращается в теги из небольшого набора.
// Ссылки — только http(s). Картинки и сырой HTML не поддерживаются.
function renderMarkdown(source) {
    const lines = String(source ?? '').replace(/\r\n?/g, '\n').split('\n');
    const out = [];
    let i = 0;

    const inline = (raw) => {
        const codes = [];
        let s = String(raw).replace(/`([^`\n]+)`/g, (_, code) => {
            codes.push(code);
            return `\u0000${codes.length - 1}\u0000`;
        });
        s = escapeHtml(s);
        s = s.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
        s = s.replace(/(^|[^*\w])\*([^*\n]+)\*(?![*\w])/g, '$1<em>$2</em>');
        s = s.replace(/\[([^\]\n]+)\]\((https?:\/\/[^\s)]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer nofollow">$1</a>');
        return s.replace(/\u0000(\d+)\u0000/g, (_, n) => `<code>${escapeHtml(codes[Number(n)])}</code>`);
    };

    const isBlank = (line) => /^\s*$/.test(line);
    const isBullet = (line) => /^\s*[-*]\s+/.test(line);
    const isNumbered = (line) => /^\s*\d+[.)]\s+/.test(line);

    while (i < lines.length) {
        const line = lines[i];
        if (isBlank(line)) { i++; continue; }

        if (/^```/.test(line)) { // блок кода
            const code = [];
            i++;
            while (i < lines.length && !/^```/.test(lines[i])) { code.push(lines[i]); i++; }
            i++;
            out.push(`<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`);
            continue;
        }

        const heading = line.match(/^(#{1,3})\s+(.+)$/);
        if (heading) {
            const level = heading[1].length + 1; // # → h2, ## → h3, ### → h4 (h1 — название гайда)
            out.push(`<h${level}>${inline(heading[2])}</h${level}>`);
            i++;
            continue;
        }

        if (/^\s*(-{3,}|\*{3,})\s*$/.test(line)) { out.push('<hr>'); i++; continue; }

        if (/^>\s?/.test(line)) {
            const quote = [];
            while (i < lines.length && /^>\s?/.test(lines[i])) { quote.push(lines[i].replace(/^>\s?/, '')); i++; }
            out.push(`<blockquote>${quote.map(inline).join('<br>')}</blockquote>`);
            continue;
        }

        if (isBullet(line) || isNumbered(line)) {
            const ordered = isNumbered(line);
            const test = ordered ? isNumbered : isBullet;
            const items = [];
            while (i < lines.length && test(lines[i])) {
                items.push(lines[i].replace(ordered ? /^\s*\d+[.)]\s+/ : /^\s*[-*]\s+/, ''));
                i++;
            }
            const tag = ordered ? 'ol' : 'ul';
            out.push(`<${tag}>${items.map(item => `<li>${inline(item)}</li>`).join('')}</${tag}>`);
            continue;
        }

        const paragraph = [];
        while (i < lines.length && !isBlank(lines[i]) &&
               !/^(```|#{1,3}\s|>\s?|\s*[-*]\s+|\s*\d+[.)]\s+|\s*(-{3,}|\*{3,})\s*$)/.test(lines[i])) {
            paragraph.push(lines[i]);
            i++;
        }
        if (!paragraph.length) { paragraph.push(line); i++; } // защита от зацикливания
        out.push(`<p>${paragraph.map(inline).join('<br>')}</p>`);
    }
    return out.join('\n');
}

function readingMinutes(text) {
    const words = String(text ?? '').trim().split(/\s+/).filter(Boolean).length;
    return Math.max(1, Math.round(words / 180));
}

function shortDate(iso) {
    const date = new Date(iso);
    return !iso || Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('ru-RU');
}

function isSafeGuideCover(url) {
    return typeof url === 'string' && url.startsWith(GUIDE_COVERS_URL_PREFIX) && !/['"()\s<>]/.test(url);
}

function guideBackground(guide) {
    const gradient = guide.game ? gameGradient(guide.game) : DEFAULT_GRADIENT;
    return isSafeGuideCover(guide.cover_url) ? `url('${guide.cover_url}') center / cover no-repeat, ${gradient}` : gradient;
}

function guideCardHtml(guide) {
    return `
        <a href="#guide/${escapeHtml(guide.id)}" class="guide-card">
            <div class="guide-card__img" style="background: ${guideBackground(guide)};"><span class="badge">${escapeHtml(guide.game || 'Гайд')}</span></div>
            <h3>${escapeHtml(guide.title)}</h3>
            ${guide.summary ? `<p>${escapeHtml(guide.summary)}</p>` : ''}
            <div class="guide-card__meta">${escapeHtml(guide.author || 'Автор')} · ${shortDate(guide.published_at || guide.created_at)}</div>
        </a>`;
}

const GUIDES_EMPTY_HTML = `
    <div class="guides-empty">
        <p>Пока нет ни одного гайда. Поделись опытом: расскажи, как поставить моды, собрать сборку или настроить игру.</p>
        <button type="button" class="btn btn--primary" data-write-guide>Написать первый гайд</button>
    </div>`;

// ---------- Загрузка данных ----------
async function fetchPublishedGuides(limit) {
    const { data, error } = await supabase
        .from('guides')
        .select(GUIDE_LIST_COLUMNS)
        .eq('status', 'published')
        .order('published_at', { ascending: false })
        .limit(limit);
    if (error) throw error;
    return data;
}

async function fetchGuideFull(id) {
    const { data, error } = await supabase
        .from('guides')
        .select('*, profiles(username, avatar_url)')
        .eq('id', id)
        .maybeSingle();
    if (error) throw error;
    return data;
}

// ---------- Главная: блок «Не знаешь, с чего начать?» ----------
async function renderHomeGuides() {
    const grid = document.getElementById('homeGuides');
    if (!grid) return;
    if (!supabase) {
        grid.innerHTML = '<div class="guides-empty"><p>Гайды появятся, когда будет подключена база данных.</p></div>';
        return;
    }
    try {
        const guides = await fetchPublishedGuides(3);
        grid.innerHTML = guides.length ? guides.map(guideCardHtml).join('') : GUIDES_EMPTY_HTML;
    } catch (err) {
        console.error('Ошибка загрузки гайдов:', err);
        grid.innerHTML = '<div class="guides-empty"><p>Не удалось загрузить гайды. Обнови страницу.</p></div>';
    }
}

// ---------- Страница «Все гайды» (#guides) ----------
let guidesPage = { list: null, shown: GUIDES_PAGE_STEP };

function guidesPageFilter() {
    const query = normalizeText(document.getElementById('guidesSearch')?.value || '');
    const tokens = query ? query.split(' ') : [];
    const game = document.getElementById('guidesGame')?.value || '';
    return (guidesPage.list || []).filter(g => {
        if (game && g.game !== game) return false;
        const hay = normalizeText([g.title, g.summary, g.author, g.game].join(' '));
        return tokens.every(t => hay.includes(t));
    });
}

function drawGuidesPage() {
    const grid = document.getElementById('guidesGrid');
    const status = document.getElementById('guidesStatus');
    const more = document.getElementById('guidesMore');
    if (!grid) return;

    const filtered = guidesPageFilter();
    const visible = filtered.slice(0, guidesPage.shown);
    grid.innerHTML = visible.map(guideCardHtml).join('');
    more?.classList.toggle('hidden', filtered.length <= visible.length);

    if (!guidesPage.list.length) {
        status.textContent = '';
        grid.innerHTML = GUIDES_EMPTY_HTML;
    } else if (!filtered.length) {
        status.textContent = 'По вашему запросу гайдов не нашлось.';
    } else {
        status.textContent = `Найдено: ${filtered.length}`;
    }
}

async function renderGuidesPage() {
    const status = document.getElementById('guidesStatus');
    const grid = document.getElementById('guidesGrid');
    if (!status || !grid) return;
    if (!supabase) {
        status.textContent = 'База данных не подключена: заполни js/config.js.';
        return;
    }
    if (guidesPage.list) {
        drawGuidesPage();
        return;
    }
    status.textContent = 'Загружаем гайды…';
    grid.innerHTML = '';
    try {
        guidesPage = { list: await fetchPublishedGuides(100), shown: GUIDES_PAGE_STEP };
        drawGuidesPage();
    } catch (err) {
        console.error('Ошибка загрузки гайдов:', err);
        status.textContent = 'Не удалось загрузить гайды. Обнови страницу.';
    }
}

// Список устарел (что-то опубликовали, изменили или удалили) — загрузим заново
function invalidateGuides() {
    guidesPage = { list: null, shown: GUIDES_PAGE_STEP };
    renderHomeGuides();
}

// ---------- Страница гайда (#guide/<id>) ----------
let guideReaderRequest = 0;

async function renderGuideReader(id) {
    const article = document.getElementById('guideArticle');
    const crumb = document.getElementById('guideCrumb');
    if (!article) return;
    if (crumb) crumb.textContent = 'Гайд';

    if (!supabase) {
        article.innerHTML = '<div class="guide-state">База данных не подключена: заполни js/config.js.</div>';
        return;
    }
    if (!authReady) {
        article.innerHTML = '<div class="guide-state">Загружаем…</div>'; // после определения сессии страница перерисуется
        return;
    }

    const requestId = ++guideReaderRequest;
    article.innerHTML = '<div class="guide-state">Загружаем гайд…</div>';
    try {
        const guide = await fetchGuideFull(id);
        if (requestId !== guideReaderRequest) return;
        if (!guide) {
            article.innerHTML = '<div class="guide-state"><h2>Гайд не найден</h2><p>Возможно, он удалён или ещё не опубликован.</p><a class="btn btn--primary" href="#guides">Все гайды</a></div>';
            document.title = HOME_TITLE;
            return;
        }

        const mine = !!currentUser && guide.user_id === currentUser.id;
        const name = guide.profiles?.username || guide.author || 'Автор';
        document.title = `${guide.title} — MODY`;
        if (crumb) crumb.textContent = guide.title;

        article.innerHTML = `
            ${isSafeGuideCover(guide.cover_url) ? `<div class="guide-hero" style="background: url('${guide.cover_url}') center / cover no-repeat;"></div>` : ''}
            <div class="guide-tags">
                <span class="badge">${escapeHtml(guide.game || 'Общее')}</span>
                ${guide.status === 'draft' ? '<span class="status-badge is-draft">Черновик — виден только тебе</span>' : ''}
            </div>
            <h1 class="guide-title">${escapeHtml(guide.title)}</h1>
            ${guide.summary ? `<p class="guide-lead">${escapeHtml(guide.summary)}</p>` : ''}
            <div class="guide-author">
                <div class="avatar guide-author__avatar"></div>
                <div>
                    ${guide.profiles?.username ? `<a class="guide-author__name" href="${profileHref(guide.profiles.username)}">${escapeHtml(name)}</a>` : `<div class="guide-author__name">${escapeHtml(name)}</div>`}
                    <div class="guide-author__meta">${shortDate(guide.published_at || guide.created_at)} · ${readingMinutes(guide.body)} мин чтения</div>
                </div>
            </div>
            <div class="guide-body">${renderMarkdown(guide.body) || '<p>Текст гайда пока пуст.</p>'}</div>
            <div class="guide-actions">
                <a class="btn btn--outline" href="#guides">← Все гайды</a>
                ${mine ? '<button type="button" class="btn btn--outline" data-reader-edit>Редактировать</button><button type="button" class="btn btn--outline btn--danger" data-reader-delete>Удалить</button>' : ''}
            </div>`;
        fillAvatar(article.querySelector('.guide-author__avatar'), guide.profiles?.avatar_url, name);
        article.dataset.guideId = guide.id;
        article._guide = guide; // нужен кнопке «Редактировать»
    } catch (err) {
        if (requestId !== guideReaderRequest) return;
        console.error('Ошибка загрузки гайда:', err);
        article.innerHTML = '<div class="guide-state">Не удалось загрузить гайд. Обнови страницу.</div>';
    }
}

// ---------- Мои руководства (#my-guides) ----------
let myGuidesRequest = 0;

function setMyGuidesState(text, { showLogin = false } = {}) {
    const list = document.getElementById('myGuidesList');
    const status = document.getElementById('myGuidesStatus');
    if (list) list.replaceChildren();
    if (status) {
        status.textContent = text;
        status.classList.toggle('hidden', !text);
    }
    document.getElementById('myGuidesLogin')?.classList.toggle('hidden', !showLogin);
}

async function renderMyGuides() {
    const list = document.getElementById('myGuidesList');
    if (!list) return;

    if (!supabase) { setMyGuidesState('База данных не подключена: заполни js/config.js.'); return; }
    if (!authReady) { setMyGuidesState('Загружаем…'); return; }
    if (!currentUser) { setMyGuidesState('Войди в аккаунт, чтобы увидеть свои руководства.', { showLogin: true }); return; }

    const requestId = ++myGuidesRequest;
    setMyGuidesState('Загружаем твои руководства…');
    try {
        const { data, error } = await supabase
            .from('guides')
            .select(GUIDE_LIST_COLUMNS)
            .eq('user_id', currentUser.id)
            .order('created_at', { ascending: false });
        if (error) throw error;
        if (requestId !== myGuidesRequest) return;

        if (!data.length) {
            setMyGuidesState('Ты ещё не написал ни одного руководства. Нажми «Написать гайд», чтобы начать.');
            return;
        }
        document.getElementById('myGuidesStatus')?.classList.add('hidden');
        const drafts = data.filter(g => g.status === 'draft').length;
        const sub = document.getElementById('myGuidesSubtitle');
        if (sub) sub.textContent = `Всего: ${data.length}${drafts ? `, черновиков: ${drafts}` : ''}.`;

        list.innerHTML = data.map(g => `
            <article class="my-guide" data-id="${escapeHtml(g.id)}" data-status="${escapeHtml(g.status)}">
                <div class="my-guide__cover" style="background: ${guideBackground(g)};"></div>
                <div class="my-guide__main">
                    <div class="my-guide__top">
                        <a class="my-guide__title" href="#guide/${escapeHtml(g.id)}">${escapeHtml(g.title)}</a>
                        <span class="status-badge ${g.status === 'published' ? 'is-published' : 'is-draft'}">${g.status === 'published' ? 'Опубликован' : 'Черновик'}</span>
                    </div>
                    ${g.summary ? `<p class="my-guide__summary">${escapeHtml(g.summary)}</p>` : ''}
                    <div class="my-guide__meta">${escapeHtml(g.game || 'Общее')} · ${shortDate(g.updated_at || g.created_at)}</div>
                </div>
                <div class="my-guide__actions">
                    <button type="button" class="btn btn--outline" data-guide-action="edit">Редактировать</button>
                    <button type="button" class="btn btn--outline" data-guide-action="toggle">${g.status === 'published' ? 'Снять с публикации' : 'Опубликовать'}</button>
                    <button type="button" class="btn btn--outline btn--danger" data-guide-action="delete">Удалить</button>
                </div>
            </article>`).join('');
    } catch (err) {
        if (requestId !== myGuidesRequest) return;
        console.error('Ошибка загрузки руководств:', err);
        setMyGuidesState('Не удалось загрузить руководства. Обнови страницу или попробуй позже.');
    }
}

function openMyGuides() {
    userMenu?.classList.add('hidden');
    if (location.hash === '#my-guides') route();
    else location.hash = '#my-guides';
}

// ---------- Редактор гайда ----------
const guideEditor = { id: null, status: 'draft', coverUrl: '', coverData: null, removeCover: false, busy: false };

function resetGuideEditor() {
    Object.assign(guideEditor, { id: null, status: 'draft', coverUrl: '', coverData: null, removeCover: false, busy: false });
    document.getElementById('guideForm')?.reset();
    setFormMessage('guideMessage', '');
    showGuideTab('write');
}

function startNewGuide() {
    if (!supabase) {
        alert('База данных не подключена: заполни js/config.js.');
        return;
    }
    if (!currentUser) {
        requireLogin('Войди в аккаунт, чтобы написать гайд.');
        return;
    }
    openGuideEditor(null);
}

function paintGuideCover() {
    const preview = document.getElementById('guideCoverPreview');
    const remove = document.getElementById('guideCoverRemove');
    if (!preview) return;
    const src = guideEditor.coverData || (!guideEditor.removeCover && isSafeGuideCover(guideEditor.coverUrl) ? guideEditor.coverUrl : '');
    preview.style.background = src ? `url('${src}') center / cover no-repeat` : '';
    preview.classList.toggle('has-image', !!src);
    remove?.classList.toggle('hidden', !src);
}

function openGuideEditor(guide) {
    resetGuideEditor();

    const select = document.getElementById('guideGame');
    select.innerHTML = '<option value="">Общее (для всех игр)</option>' +
        GAMES.map(g => `<option value="${escapeHtml(g.name)}">${escapeHtml(g.name)}</option>`).join('');

    if (guide) {
        guideEditor.id = guide.id;
        guideEditor.status = guide.status;
        guideEditor.coverUrl = guide.cover_url || '';
        document.getElementById('guideTitle').value = guide.title || '';
        document.getElementById('guideSummary').value = guide.summary || '';
        document.getElementById('guideBody').value = guide.body || '';
        if (guide.game && ![...select.options].some(o => o.value === guide.game)) select.add(new Option(guide.game, guide.game));
        select.value = guide.game || '';
    }

    const published = guideEditor.status === 'published';
    document.getElementById('guideEditorTitle').textContent = guide ? 'Редактировать гайд' : 'Новый гайд';
    const first = document.getElementById('guideSaveMain');
    const second = document.getElementById('guideSaveAlt');
    first.textContent = published ? 'Сохранить изменения' : 'Опубликовать';
    first.dataset.status = published ? 'published' : 'published';
    second.textContent = published ? 'Снять с публикации' : 'Сохранить черновик';
    second.dataset.status = published ? 'draft' : 'draft';
    document.getElementById('guideDeleteBtn')?.classList.toggle('hidden', !guide);

    paintGuideCover();
    openModal(guideEditorModal);
}

function showGuideTab(tab) {
    const writing = tab === 'write';
    document.getElementById('guideWritePane')?.classList.toggle('hidden', !writing);
    document.getElementById('guidePreview')?.classList.toggle('hidden', writing);
    document.querySelectorAll('[data-guide-tab]').forEach(btn => btn.classList.toggle('is-active', btn.dataset.guideTab === tab));
    if (!writing) {
        const body = document.getElementById('guideBody').value;
        document.getElementById('guidePreview').innerHTML = body.trim()
            ? `<div class="guide-body">${renderMarkdown(body)}</div>`
            : '<p class="review-note">Здесь появится предпросмотр. Напиши что-нибудь на вкладке «Текст».</p>';
    }
}

// Кнопки форматирования над полем текста
function applyMarkdown(action) {
    const area = document.getElementById('guideBody');
    if (!area) return;
    const { selectionStart: start, selectionEnd: end, value } = area;
    const selected = value.slice(start, end);

    const wrap = (before, after, placeholder) => {
        const inner = selected || placeholder;
        area.setRangeText(before + inner + after, start, end, 'end');
        area.setSelectionRange(start + before.length, start + before.length + inner.length);
    };
    const prefixLines = (makePrefix) => {
        const lineStart = value.lastIndexOf('\n', start - 1) + 1;
        const nextBreak = value.indexOf('\n', end);
        const lineEnd = nextBreak === -1 ? value.length : nextBreak;
        const block = value.slice(lineStart, lineEnd).split('\n').map((line, n) => makePrefix(n) + line).join('\n');
        area.setRangeText(block, lineStart, lineEnd, 'select');
    };

    switch (action) {
        case 'bold': wrap('**', '**', 'жирный текст'); break;
        case 'italic': wrap('*', '*', 'курсив'); break;
        case 'code': wrap('`', '`', 'код'); break;
        case 'link': wrap('[', '](https://)', 'текст ссылки'); break;
        case 'h2': prefixLines(() => '# '); break;
        case 'h3': prefixLines(() => '## '); break;
        case 'ul': prefixLines(() => '- '); break;
        case 'ol': prefixLines((n) => `${n + 1}. `); break;
        case 'quote': prefixLines(() => '> '); break;
        default: return;
    }
    area.focus();
}

async function uploadGuideCover(dataUrl) {
    const blob = await (await fetch(dataUrl)).blob();
    const path = `${currentUser.id}/${Date.now()}.jpg`;
    const { error } = await supabase.storage
        .from(GUIDE_COVERS_BUCKET)
        .upload(path, blob, { contentType: 'image/jpeg', cacheControl: '31536000', upsert: false });
    if (error) throw error;
    return supabase.storage.from(GUIDE_COVERS_BUCKET).getPublicUrl(path).data.publicUrl;
}

function removeGuideCoverFile(url) {
    if (!isSafeGuideCover(url) || !supabase) return;
    supabase.storage.from(GUIDE_COVERS_BUCKET).remove([url.slice(GUIDE_COVERS_URL_PREFIX.length)]).catch(() => {});
}

async function saveGuide(targetStatus) {
    if (!supabase || !currentUser || guideEditor.busy) return;
    setFormMessage('guideMessage', '');

    const title = document.getElementById('guideTitle').value.trim();
    const summary = document.getElementById('guideSummary').value.trim();
    const body = document.getElementById('guideBody').value.trim();
    const game = document.getElementById('guideGame').value || null;

    if (!title) {
        setFormMessage('guideMessage', 'Укажи название гайда.');
        return;
    }
    if (targetStatus === 'published' && body.length < GUIDE_MIN_BODY) {
        setFormMessage('guideMessage', `Для публикации нужен текст не короче ${GUIDE_MIN_BODY} символов. Пока можно сохранить черновик.`);
        return;
    }

    guideEditor.busy = true;
    const buttons = [...document.querySelectorAll('#guideForm button[type="submit"]')];
    buttons.forEach(b => { b.disabled = true; });
    setFormMessage('guideMessage', 'Сохраняем…', 'info');

    try {
        let coverUrl = guideEditor.removeCover ? null : (guideEditor.coverUrl || null);
        if (guideEditor.coverData) coverUrl = await uploadGuideCover(guideEditor.coverData);

        const payload = { title, summary, body, game, cover_url: coverUrl, status: targetStatus };
        let id = guideEditor.id;
        if (id) {
            const { data, error } = await supabase.from('guides').update(payload).eq('id', id).select('id');
            if (error) throw error;
            if (!data || data.length === 0) throw new Error('нет прав на изменение этого гайда — войди заново');
        } else {
            const { data, error } = await supabase.from('guides').insert(payload).select('id').single();
            if (error) throw error;
            id = data.id;
        }

        if (guideEditor.coverUrl && guideEditor.coverUrl !== coverUrl) removeGuideCoverFile(guideEditor.coverUrl);

        closeModal(guideEditorModal);
        invalidateGuides();
        // Опубликовали — показываем гайд, сохранили черновик — открываем «Мои руководства»
        const target = targetStatus === 'published' ? `#guide/${id}` : '#my-guides';
        if (location.hash === target) route();
        else location.hash = target;
    } catch (err) {
        console.error('Ошибка сохранения гайда:', err);
        setFormMessage('guideMessage', `Не удалось сохранить гайд: ${err.message || err}`);
    } finally {
        guideEditor.busy = false;
        buttons.forEach(b => { b.disabled = false; });
    }
}

async function deleteGuide(id, coverUrl = '') {
    if (!supabase || !id) return false;
    if (!confirm('Удалить гайд? Это действие нельзя отменить.')) return false;
    try {
        const { data, error } = await supabase.from('guides').delete().eq('id', id).select('id');
        if (error) throw error;
        if (!data || data.length === 0) throw new Error('нет прав на удаление этого гайда');
        removeGuideCoverFile(coverUrl);
        invalidateGuides();
        return true;
    } catch (err) {
        console.error('Ошибка удаления гайда:', err);
        alert(`Не удалось удалить гайд: ${err.message || err}`);
        return false;
    }
}

// ---------- Обработчики ----------
// Любая кнопка «Написать гайд»
document.addEventListener('click', (e) => {
    if (e.target.closest('[data-write-guide]')) startNewGuide();
});

document.getElementById('myGuidesLogin')?.addEventListener('click', () => requireLogin('Войди, чтобы увидеть свои руководства.'));

// Кнопки на странице гайда
document.getElementById('guideArticle')?.addEventListener('click', async (e) => {
    const article = e.currentTarget;
    const guide = article._guide;
    if (!guide) return;
    if (e.target.closest('[data-reader-edit]')) {
        openGuideEditor(guide);
    } else if (e.target.closest('[data-reader-delete]')) {
        if (await deleteGuide(guide.id, guide.cover_url)) location.hash = '#my-guides';
    }
});

// Кнопки в списке «Мои руководства»
document.getElementById('myGuidesList')?.addEventListener('click', async (e) => {
    const button = e.target.closest('[data-guide-action]');
    if (!button) return;
    const row = button.closest('.my-guide');
    const id = row.dataset.id;
    const action = button.dataset.guideAction;
    button.disabled = true;
    try {
        if (action === 'delete') {
            const full = await fetchGuideFull(id);
            if (await deleteGuide(id, full?.cover_url)) renderMyGuides();
        } else {
            const guide = await fetchGuideFull(id);
            if (!guide) { renderMyGuides(); return; }
            if (action === 'edit') {
                openGuideEditor(guide);
            } else if (action === 'toggle') {
                const publishing = guide.status !== 'published';
                if (publishing && (guide.body || '').trim().length < GUIDE_MIN_BODY) {
                    alert(`Для публикации нужен текст не короче ${GUIDE_MIN_BODY} символов. Допиши гайд и опубликуй его.`);
                    openGuideEditor(guide);
                    return;
                }
                const { data, error } = await supabase.from('guides')
                    .update({ status: publishing ? 'published' : 'draft' }).eq('id', id).select('id');
                if (error) throw error;
                if (!data || data.length === 0) throw new Error('нет прав на изменение этого гайда');
                invalidateGuides();
                renderMyGuides();
            }
        }
    } catch (err) {
        console.error('Ошибка действия с гайдом:', err);
        alert(`Не удалось выполнить действие: ${err.message || err}`);
    } finally {
        button.disabled = false;
    }
});

// Страница «Все гайды»: поиск, фильтр, «Показать ещё»
document.getElementById('guidesSearch')?.addEventListener('input', () => { guidesPage.shown = GUIDES_PAGE_STEP; if (guidesPage.list) drawGuidesPage(); });
document.getElementById('guidesGame')?.addEventListener('change', () => { guidesPage.shown = GUIDES_PAGE_STEP; if (guidesPage.list) drawGuidesPage(); });
document.getElementById('guidesMore')?.addEventListener('click', () => { guidesPage.shown += GUIDES_PAGE_STEP; drawGuidesPage(); });

// Редактор: вкладки, форматирование, обложка, отправка
document.querySelectorAll('[data-guide-tab]').forEach(btn => btn.addEventListener('click', () => showGuideTab(btn.dataset.guideTab)));
document.querySelectorAll('[data-md]').forEach(btn => btn.addEventListener('click', () => applyMarkdown(btn.dataset.md)));

document.getElementById('guideCoverInput')?.addEventListener('change', async (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.includes(file.type)) {
        setFormMessage('guideMessage', 'Для обложки подходят только PNG, JPG и WEBP.');
        return;
    }
    if (file.size > MAX_IMAGE_SIZE) {
        setFormMessage('guideMessage', 'Обложка больше 10 МБ. Выбери поменьше.');
        return;
    }
    try {
        guideEditor.coverData = await compressImage(file);
        guideEditor.removeCover = false;
        setFormMessage('guideMessage', '');
        paintGuideCover();
    } catch {
        setFormMessage('guideMessage', 'Не удалось прочитать изображение.');
    }
});

document.getElementById('guideCoverRemove')?.addEventListener('click', () => {
    guideEditor.coverData = null;
    guideEditor.removeCover = true;
    paintGuideCover();
});

document.getElementById('guideForm')?.addEventListener('submit', (e) => {
    e.preventDefault();
    saveGuide(e.submitter?.dataset.status || 'draft');
});

document.getElementById('guideDeleteBtn')?.addEventListener('click', async () => {
    const id = guideEditor.id;
    const cover = guideEditor.coverUrl;
    if (!id) return;
    if (await deleteGuide(id, cover)) {
        closeModal(guideEditorModal);
        if (location.hash.startsWith('#guide/')) location.hash = '#my-guides';
        else if (location.hash === '#my-guides') renderMyGuides();
    }
});

// Поле «игра» на странице «Все гайды»
(function fillGuidesGameFilter() {
    const select = document.getElementById('guidesGame');
    if (!select) return;
    select.innerHTML = '<option value="">Все игры</option>' +
        GAMES.map(g => `<option value="${escapeHtml(g.name)}">${escapeHtml(g.name)}</option>`).join('');
})();

// ==========================================
// ИЗБРАННОЕ (закладки на модах, страница #favorites)
// ==========================================
// Закладку ставит вошедший пользователь; список избранного видит только он сам (правило в базе).

const favoriteIds = new Set();   // id модов, которые у пользователя в избранном
const favoriteBusy = new Set();  // id модов, по которым сейчас идёт запрос (защита от двойных кликов)
const favoritesView = document.getElementById('favoritesView');
const favoritesGrid = document.getElementById('favoritesGrid');
let favoritesRequest = 0;

// Раскрашиваем закладки на всех карточках и кнопку на странице мода по текущему списку избранного
function paintFavorites() {
    document.querySelectorAll('.mod-card').forEach(card => {
        const button = card.querySelector('.bookmark');
        if (!button) return;
        const active = !!card.dataset.id && favoriteIds.has(card.dataset.id);
        button.dataset.active = active ? '1' : '';
        button.classList.toggle('is-active', active);
        button.style.color = active ? 'var(--accent)' : '';
        button.querySelector('path')?.setAttribute('fill', active ? 'currentColor' : 'none');
        button.setAttribute('aria-pressed', String(active));
        button.title = active ? 'Убрать из избранного' : 'В избранное';
    });
    renderFavoriteButton();
}

function renderFavoriteButton() {
    const button = document.getElementById('favoriteModBtn');
    if (!button) return;
    const available = !!currentMod?.id;
    button.classList.toggle('hidden', !available);
    if (!available) return;
    const active = favoriteIds.has(currentMod.id);
    button.textContent = active ? '★ В избранном' : '☆ В избранное';
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
}

// Загружаем избранное пользователя (после входа)
async function loadFavorites() {
    if (!supabase || !currentUser) return;
    const userId = currentUser.id;
    const { data, error } = await supabase.from('favorites').select('mod_id').eq('user_id', userId);
    if (error || currentUser?.id !== userId) {
        if (error) console.error('Не удалось загрузить избранное:', error);
        return;
    }
    favoriteIds.clear();
    data.forEach(row => favoriteIds.add(row.mod_id));
    paintFavorites();
}

// Поставить или убрать закладку (сначала меняем на экране, потом сохраняем; при ошибке возвращаем как было)
async function toggleFavorite(modId) {
    if (!modId) return;
    if (!supabase) {
        alert('База данных не подключена: заполни js/config.js.');
        return;
    }
    if (!currentUser) {
        requireLogin('Войди, чтобы добавлять моды в избранное.');
        return;
    }
    if (favoriteBusy.has(modId)) return;

    const adding = !favoriteIds.has(modId);
    favoriteBusy.add(modId);
    if (adding) favoriteIds.add(modId); else favoriteIds.delete(modId);
    paintFavorites();

    try {
        if (adding) {
            const { error } = await supabase.from('favorites').insert({ mod_id: modId });
            if (error && error.code !== '23505') throw error; // 23505 — уже в избранном, это не ошибка
        } else {
            const { error } = await supabase.from('favorites').delete().eq('mod_id', modId).eq('user_id', currentUser.id);
            if (error) throw error;
            if (location.hash === '#favorites') removeFavoriteCard(modId);
        }
    } catch (err) {
        console.error('Ошибка избранного:', err);
        if (adding) favoriteIds.delete(modId); else favoriteIds.add(modId);
        paintFavorites();
        if (location.hash === '#favorites') renderFavorites();
        alert(`Не удалось обновить избранное: ${err.message || err}`);
    } finally {
        favoriteBusy.delete(modId);
    }
}

function toggleFavoriteFromCard(card) {
    const id = card?.dataset.id;
    if (!id) {
        alert('Эта карточка демонстрационная и не хранится в базе, её нельзя добавить в избранное.');
        return;
    }
    toggleFavorite(id);
}

// Убрали мод из избранного на странице «Избранное» — карточка исчезает сразу
function removeFavoriteCard(modId) {
    if (!favoritesGrid) return;
    [...favoritesGrid.querySelectorAll('.mod-card')].filter(c => c.dataset.id === modId).forEach(c => c.remove());
    const left = favoritesGrid.querySelectorAll('.mod-card').length;
    if (left === 0) renderFavorites();
    else setFavoritesSubtitle(left);
}

function setFavoritesSubtitle(count) {
    const sub = document.getElementById('favoritesSubtitle');
    if (sub) sub.textContent = count ? `Всего: ${count} ${modsWord(count)}. Нажми на закладку, чтобы убрать мод из избранного.` : 'Моды, которые ты сохранил, чтобы вернуться к ним позже.';
}

function setFavoritesState(text, { showLogin = false, showCatalog = false } = {}) {
    favoritesGrid?.replaceChildren();
    const status = document.getElementById('favoritesStatus');
    if (status) {
        status.textContent = text;
        status.classList.toggle('hidden', !text);
    }
    document.getElementById('favoritesLogin')?.classList.toggle('hidden', !showLogin);
    document.getElementById('favoritesCatalog')?.classList.toggle('hidden', !showCatalog);
    setFavoritesSubtitle(0);
}

async function renderFavorites() {
    if (!favoritesGrid) return;

    if (!supabase) { setFavoritesState('База данных не подключена: заполни js/config.js.'); return; }
    if (!authReady) { setFavoritesState('Загружаем…'); return; }
    if (!currentUser) { setFavoritesState('Войди в аккаунт, чтобы увидеть избранное.', { showLogin: true }); return; }

    const requestId = ++favoritesRequest;
    setFavoritesState('Загружаем избранное…');
    try {
        const { data, error } = await supabase
            .from('favorites')
            .select('created_at, mods(*)')
            .eq('user_id', currentUser.id)
            .order('created_at', { ascending: false });
        if (error) throw error;
        if (requestId !== favoritesRequest) return;

        const mods = data.map(row => row.mods).filter(Boolean).map(rowToMod);
        mods.forEach(mod => {
            modsCache.set(mod.id, mod);
            favoriteIds.add(mod.id);
        });

        if (!mods.length) {
            setFavoritesState('В избранном пока пусто. Нажми на закладку на карточке мода, чтобы сохранить его здесь.', { showCatalog: true });
            return;
        }
        favoritesGrid.innerHTML = mods.map(mod => createModCard(mod)).join('');
        document.getElementById('favoritesStatus')?.classList.add('hidden');
        document.getElementById('favoritesLogin')?.classList.add('hidden');
        document.getElementById('favoritesCatalog')?.classList.add('hidden');
        setFavoritesSubtitle(mods.length);
        paintFavorites();
    } catch (err) {
        if (requestId !== favoritesRequest) return;
        console.error('Ошибка загрузки избранного:', err);
        setFavoritesState('Не удалось загрузить избранное. Обнови страницу или попробуй позже.');
    }
}

function openFavorites() {
    userMenu?.classList.add('hidden');
    if (location.hash === '#favorites') route();
    else location.hash = '#favorites';
}

document.getElementById('favoriteModBtn')?.addEventListener('click', () => toggleFavorite(currentMod?.id));
document.getElementById('favoritesLogin')?.addEventListener('click', () => requireLogin('Войди, чтобы увидеть избранное.'));

// ==========================================
// ВКЛАДКИ В ДЕТАЛЬНОМ ОКНЕ
// ==========================================

const DETAIL_SECTIONS = ['overview', 'description', 'install', 'files', 'reviews'];
let detailSpyPause = 0;

function detailBox() {
    return modDetailModal?.querySelector('.modal__box--detail');
}

function setActiveDetailTab(name) {
    document.querySelectorAll('#detailTabs a').forEach(t => t.classList.toggle('active', t.dataset.tab === name));
}

// Флажок: плавно переносит к разделу (панель вкладок липкая, поэтому вычитаем её высоту)
function scrollToDetailSection(name) {
    const target = document.getElementById(`tab-${name}`);
    const box = detailBox();
    if (!target || !box) return;
    const tabsHeight = document.getElementById('detailTabs')?.offsetHeight || 0;
    const top = target.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop - tabsHeight - 8;
    detailSpyPause = performance.now() + 700; // пока едем, подсветку не дёргаем
    setActiveDetailTab(name);
    box.scrollTo({ top: Math.max(0, top), behavior: 'smooth' });
}

// При прокрутке подсвечиваем флажок раздела, который сейчас на экране
function updateDetailSpy() {
    const box = detailBox();
    if (!box || performance.now() < detailSpyPause) return;
    const boxTop = box.getBoundingClientRect().top;
    const limit = (document.getElementById('detailTabs')?.offsetHeight || 0) + 40;
    let current = DETAIL_SECTIONS[0];
    for (const name of DETAIL_SECTIONS) {
        const el = document.getElementById(`tab-${name}`);
        if (el && el.getBoundingClientRect().top - boxTop <= limit) current = name;
    }
    if (box.scrollTop + box.clientHeight >= box.scrollHeight - 4) current = DETAIL_SECTIONS[DETAIL_SECTIONS.length - 1];
    setActiveDetailTab(current);
}

function activateTab(tabName) {
    scrollToDetailSection(tabName);
}

function resetDetailTabs() {
    detailSpyPause = 0;
    setActiveDetailTab(DETAIL_SECTIONS[0]);
    const box = detailBox();
    if (box) box.scrollTop = 0;
}

modDetailModal?.addEventListener('click', (e) => {
    const link = e.target.closest('a[data-tab]');
    if (!link) return;
    e.preventDefault();
    scrollToDetailSection(link.dataset.tab);
});

detailBox()?.addEventListener('scroll', () => requestAnimationFrame(updateDetailSpy), { passive: true });

document.getElementById('openAuthorProfile')?.addEventListener('click', () => {
    const name = currentMod?.author;
    if (!name || name === 'Автор' || name === 'Гость') return;
    closeModal(modDetailModal);
    goToProfile(name);
});

// ==========================================
// ПРОФИЛЬ ПОЛЬЗОВАТЕЛЯ (#user/<ник>[/mods | /guides | /reviews | /favorites])
// ==========================================
// Как профиль в Steam: шапка с аватаркой, «Недавняя активность» и меню разделов справа.
// Каждый раздел — отдельная «страница» со своим адресом.

const PROFILE_TABS = [
    { id: 'mods', label: 'Моды' },
    { id: 'guides', label: 'Гайды' },
    { id: 'reviews', label: 'Отзывы' },
    { id: 'favorites', label: 'Избранное', ownOnly: true },
    { id: 'overview', label: 'Активность' }
];
const profileState = { key: '', request: 0, data: null };

function profileHref(name, tab = 'mods') {
    return `#user/${encodeURIComponent(name)}${tab === 'mods' ? '' : '/' + tab}`;
}

function goToProfile(name) {
    userMenu?.classList.add('hidden');
    if (!name) return;
    const target = profileHref(name);
    if (location.hash === target) route();
    else location.hash = target;
}

function setProfileState(text, withHomeLink = false) {
    const root = document.getElementById('profileRoot');
    if (!root) return;
    root.innerHTML = `<div class="my-works-state"><p>${escapeHtml(text)}</p>${withHomeLink ? '<a class="btn btn--primary" href="#home">На главную</a>' : ''}</div>`;
}

async function fetchProfileBundle(name) {
    const pattern = name.replace(/[\\%_]/g, m => '\\' + m); // в ilike «_» и «%» — подстановочные знаки
    let { data: rows, error } = await supabase
        .from('profiles')
        .select('id, username, avatar_url, created_at, banner_url')
        .ilike('username', pattern)
        .limit(5);
    if (error) {
        // Колонки banner_url может ещё не быть (supabase-banner.sql не запускали): грузим профиль без неё
        ({ data: rows, error } = await supabase
            .from('profiles')
            .select('id, username, avatar_url, created_at')
            .ilike('username', pattern)
            .limit(5));
    }
    if (error) throw error;
    const profile = (rows || []).find(r => r.username.toLowerCase() === name.toLowerCase());
    if (!profile) return null;

    const [modsRes, guidesRes, reviewsRes] = await Promise.all([
        supabase.from('mods').select('*').eq('user_id', profile.id).order('created_at', { ascending: false }),
        supabase.from('guides').select(GUIDE_LIST_COLUMNS).eq('user_id', profile.id).eq('status', 'published')
            .order('published_at', { ascending: false }).limit(60),
        supabase.from('reviews').select('id, mod_id, rating, body, created_at').eq('user_id', profile.id)
            .order('created_at', { ascending: false }).limit(100)
    ]);
    if (modsRes.error) throw modsRes.error;

    const mods = modsRes.data.map(rowToMod);
    mods.forEach(m => modsCache.set(m.id, m));
    // Гайды и отзывы — необязательные части: если таблицы нет или запрос не удался, страница всё равно откроется
    const guides = guidesRes.error ? [] : guidesRes.data;
    let reviews = reviewsRes.error ? [] : reviewsRes.data;

    // К отзывам нужны названия модов, которых ещё нет в кеше
    const missing = [...new Set(reviews.map(r => String(r.mod_id)))].filter(id => !modsCache.has(id));
    if (missing.length) {
        const { data } = await supabase.from('mods').select('*').in('id', missing);
        (data || []).forEach(row => { const m = rowToMod(row); modsCache.set(m.id, m); });
    }
    reviews = reviews.filter(r => modsCache.has(String(r.mod_id)));

    return { profile, mods, guides, reviews };
}

async function fetchOwnFavoriteMods() {
    const { data, error } = await supabase
        .from('favorites')
        .select('created_at, mods(*)')
        .eq('user_id', currentUser.id)
        .order('created_at', { ascending: false });
    if (error) throw error;
    const mods = data.map(row => row.mods).filter(Boolean).map(rowToMod);
    mods.forEach(m => { modsCache.set(m.id, m); favoriteIds.add(m.id); });
    return mods;
}

function profileRowHtml(mod) {
    const gradient = gameGradient(mod.game);
    const cover = safeImages(mod)[0];
    const bg = cover ? `url('${cover}') center / cover no-repeat, ${gradient}` : gradient;
    const updated = formatDate(mod.updatedAt || mod.createdAt);
    return `
        <div class="profile-row" data-open-mod="${escapeHtml(mod.id)}">
            <div class="profile-row__cover" style="background: ${bg};"></div>
            <div class="profile-row__main">
                <div class="profile-row__title">${escapeHtml(mod.title || 'Без названия')}</div>
                <div class="profile-row__meta">
                    <span>${formatCount(mod.downloads)} скачиваний</span>
                    ${updated ? `<span>обновлён ${escapeHtml(updated)}</span>` : ''}
                </div>
            </div>
            <div class="profile-row__sub">
                <span>${escapeHtml(mod.game || 'Игра')}</span>
                <span>${escapeHtml(mod.category || 'Разное')}</span>
                ${mod.ratingCount ? `${starsHtml(mod.ratingAvg)}<span>${formatRating(mod.ratingAvg)} (${mod.ratingCount})</span>` : '<span>Пока без оценок</span>'}
            </div>
        </div>`;
}

function profileReviewHtml(review) {
    const mod = modsCache.get(String(review.mod_id));
    return `
        <div class="profile-review" data-open-mod="${escapeHtml(String(review.mod_id))}">
            <div class="profile-review__head">
                <span class="profile-review__mod">${escapeHtml(mod?.title || 'Мод')}</span>
                <span class="profile-review__game">${escapeHtml(mod?.game || '')}</span>
                ${starsHtml(review.rating)}
            </div>
            ${review.body ? `<p>${escapeHtml(review.body)}</p>` : ''}
            <div class="profile-review__date">${escapeHtml(shortDate(review.created_at))}</div>
        </div>`;
}

function profileEmptyHtml(own, ownText, otherText, button = '') {
    return `<div class="profile-empty"><p>${escapeHtml(own ? ownText : otherText)}</p>${own ? button : ''}</div>`;
}

const PROFILE_UPLOAD_BTN = '<button type="button" class="btn btn--primary" data-profile-upload>Загрузить мод</button>';
const PROFILE_GUIDE_BTN = '<button type="button" class="btn btn--primary" data-write-guide>Написать гайд</button>';

function profileOverviewHtml(b, own) {
    const totalDownloads = b.mods.reduce((sum, m) => sum + m.downloads, 0);
    const name = b.profile.username;
    if (!b.mods.length && !b.guides.length && !b.reviews.length) {
        return `<div class="profile-panel">${profileEmptyHtml(own,
            'Здесь пока пусто. Опубликуй первый мод — он появится в «Недавней активности».',
            'Этот пользователь пока ничего не опубликовал.', PROFILE_UPLOAD_BTN)}</div>`;
    }

    let html = '';
    if (b.mods.length) {
        html += `
            <div class="profile-panel">
                <div class="profile-panel__bar"><span>Недавняя активность</span><span>${formatCount(totalDownloads)} скачиваний всего</span></div>
                <div class="profile-panel__body">${b.mods.slice(0, 3).map(profileRowHtml).join('')}</div>
                <div class="profile-panel__links">
                    <a href="${profileHref(name, 'mods')}">Все моды</a><i>|</i>
                    <a href="${profileHref(name, 'guides')}">Гайды</a><i>|</i>
                    <a href="${profileHref(name, 'reviews')}">Отзывы</a>
                </div>
            </div>`;
    }
    if (b.guides.length) {
        html += `
            <div class="profile-panel">
                <div class="profile-panel__bar"><span>Гайды</span><span>${b.guides.length} ${plural(b.guides.length, 'гайд', 'гайда', 'гайдов')}</span></div>
                <div class="profile-panel__body"><div class="guides-grid">${b.guides.slice(0, 3).map(guideCardHtml).join('')}</div></div>
            </div>`;
    }
    if (b.reviews.length) {
        html += `
            <div class="profile-panel">
                <div class="profile-panel__bar"><span>Последние отзывы</span><span>${b.reviews.length} ${plural(b.reviews.length, 'отзыв', 'отзыва', 'отзывов')}</span></div>
                <div class="profile-panel__body">${b.reviews.slice(0, 3).map(profileReviewHtml).join('')}</div>
            </div>`;
    }
    return html;
}

function profileGames(mods) {
    return [...new Set(mods.map(m => m.game).filter(Boolean))];
}

// Средняя оценка по всем модам автора с учётом числа оценок у каждого
function profileRating(mods) {
    const rated = mods.filter(m => m.ratingCount > 0);
    const total = rated.reduce((sum, m) => sum + m.ratingCount, 0);
    if (!total) return '—';
    return formatRating(rated.reduce((sum, m) => sum + m.ratingAvg * m.ratingCount, 0) / total);
}

// Мод в списке «Моды автора»: обложка слева, описание и цифры справа
function profileModHtml(mod) {
    const gradient = gameGradient(mod.game);
    const cover = safeImages(mod)[0];
    const bg = cover ? `url('${cover}') center / cover no-repeat, ${gradient}` : gradient;
    return `
        <article class="profile-mod" data-open-mod="${escapeHtml(mod.id)}">
            <div class="profile-mod__cover" style="background: ${bg};"></div>
            <div class="profile-mod__body">
                <div class="profile-mod__game">${escapeHtml(mod.game || 'Игра')} · ${escapeHtml(mod.category || 'Разное')}</div>
                <h3 class="profile-mod__title">${escapeHtml(mod.title || 'Без названия')}</h3>
                <p class="profile-mod__desc">${escapeHtml(mod.description || 'Описание отсутствует.')}</p>
                <div class="profile-mod__foot">
                    <span>↓ ${escapeHtml(formatCount(mod.downloads))}</span>
                    <span>★ ${escapeHtml(formatRating(mod.ratingAvg))}</span>
                    <span class="profile-mod__open">Открыть мод ↗</span>
                </div>
            </div>
        </article>`;
}

function profileTabHtml(b, own, tab) {
    if (tab === 'mods') {
        return `<h2 class="profile-title">Моды автора</h2>` + (b.mods.length
            ? `<div class="profile-mods">${b.mods.map(profileModHtml).join('')}</div>`
            : profileEmptyHtml(own, 'Ты ещё не загрузил ни одного мода.', 'Этот пользователь ещё не загрузил ни одного мода.', PROFILE_UPLOAD_BTN));
    }
    if (tab === 'guides') {
        return `<h2 class="profile-title">Гайды</h2>` + (b.guides.length
            ? `<div class="guides-grid">${b.guides.map(guideCardHtml).join('')}</div>`
            : profileEmptyHtml(own, 'Ты ещё не опубликовал ни одного гайда.', 'Этот пользователь ещё не опубликовал ни одного гайда.', PROFILE_GUIDE_BTN));
    }
    if (tab === 'reviews') {
        return `<h2 class="profile-title">Отзывы</h2>` + (b.reviews.length
            ? `<div class="profile-panel__body" style="padding:0">${b.reviews.map(profileReviewHtml).join('')}</div>`
            : profileEmptyHtml(false, '', own ? 'Ты ещё не оставил ни одного отзыва.' : 'Этот пользователь ещё не оставил ни одного отзыва.'));
    }
    if (tab === 'favorites') return '<h2 class="profile-title">Избранное</h2><div id="profileFavorites"><div class="profile-empty">Загружаем…</div></div>';
    return `<h2 class="profile-title">Активность</h2>` + profileOverviewHtml(b, own);
}

function drawProfile(tab) {
    const root = document.getElementById('profileRoot');
    const b = profileState.data;
    if (!root || !b) return;

    const own = !!currentUser && b.profile.id === currentUser.id;
    const tabs = PROFILE_TABS.filter(t => !t.ownOnly || own);
    if (!tabs.some(t => t.id === tab)) tab = 'mods';

    const name = b.profile.username;
    const totalDownloads = b.mods.reduce((sum, m) => sum + m.downloads, 0);
    const counts = { mods: b.mods.length, guides: b.guides.length, reviews: b.reviews.length, favorites: favoriteIds.size };
    const since = formatDate(b.profile.created_at);
    const games = profileGames(b.mods);
    const top = [...b.mods].sort(CATALOG_SORTS.popular)[0];
    const customBanner = isSafeAvatarUrl(b.profile.banner_url) ? b.profile.banner_url : '';
    const topImage = customBanner || (top ? safeImages(top)[0] : '');
    const shade = 'linear-gradient(180deg, rgba(4, 22, 29, 0.15) 0%, rgba(4, 22, 29, 0.85) 100%)';
    const bannerBg = topImage
        ? `${shade}, url('${topImage}') center / cover no-repeat`
        : `${shade}, linear-gradient(135deg, #14636b 0%, #0d3545 55%, #08202b 100%)`;
    const subtitle = games.length
        ? `Моды для ${games.slice(0, 3).join(', ')}${games.length > 3 ? ' и других игр' : ''}`
        : (since ? `На MODY с ${since}` : 'Участник MODY');

    document.title = `${name} — MODY`;
    const crumb = document.getElementById('profileCrumb');
    if (crumb) crumb.textContent = name;

    root.innerHTML = `
        <header class="profile-hero">
            <div class="profile-banner" style="background: ${bannerBg};">
                ${top && !customBanner ? `<span class="profile-banner__caption">${escapeHtml(top.title)}</span>` : ''}
                ${own ? '<button type="button" class="btn btn--outline profile-banner__edit" data-profile-edit>Сменить фон</button>' : ''}
            </div>
            <div class="profile-hero__row">
                <div class="profile-avatar"></div>
                <div class="profile-hero__info">
                    <h1 class="profile-name">${escapeHtml(name)}
                        <span class="profile-role">${b.mods.length ? 'Автор модов' : 'Участник'}</span>
                        ${own ? '<span class="profile-you">это ты</span>' : ''}
                    </h1>
                    <p class="profile-sub">${escapeHtml(subtitle)}</p>
                </div>
                <div class="profile-hero__actions">
                    ${own ? '<button type="button" class="btn btn--primary" data-profile-edit>Настроить профиль</button>' : ''}
                    <button type="button" class="btn btn--outline" data-profile-share>Поделиться</button>
                </div>
            </div>
            <div class="profile-stats">
                <div><b>${b.mods.length}</b><span>${plural(b.mods.length, 'Опубликованный мод', 'Опубликованных мода', 'Опубликованных модов')}</span></div>
                <div><b>${escapeHtml(formatCount(totalDownloads))}</b><span>Скачиваний</span></div>
                <div><b>${escapeHtml(profileRating(b.mods))}</b><span>Оценка модов</span></div>
            </div>
        </header>

        <nav class="profile-tabs" aria-label="Разделы профиля">
            ${tabs.map(t => `<a href="${profileHref(name, t.id)}" class="${t.id === tab ? 'active' : ''}">${t.label}${counts[t.id] !== undefined ? `<em>${counts[t.id]}</em>` : ''}</a>`).join('')}
        </nav>

        <div class="profile-body">
            <div class="profile-main">${profileTabHtml(b, own, tab)}</div>
            <aside class="profile-aside">
                <h2 class="profile-title">Об авторе</h2>
                <div class="profile-panel profile-about">
                    <p>${escapeHtml(name)} ${b.mods.length ? 'публикует моды на MODY.' : 'участник MODY.'}</p>
                    ${games.length ? `<div class="profile-about__row"><span>Игры</span><b>${games.map(escapeHtml).join(', ')}</b></div>` : ''}
                    ${since ? `<div class="profile-about__row"><span>На MODY с</span><b>${escapeHtml(since)}</b></div>` : ''}
                    <div class="profile-about__row"><span>Гайдов</span><b>${b.guides.length}</b></div>
                    <div class="profile-about__row"><span>Отзывов</span><b>${b.reviews.length}</b></div>
                </div>
            </aside>
        </div>`;

    fillAvatar(root.querySelector('.profile-avatar'), b.profile.avatar_url, name);
    paintFavorites();
    if (tab === 'favorites') loadProfileFavorites(profileState.request);
}

async function shareProfile(button) {
    const original = button.textContent;
    try {
        await navigator.clipboard.writeText(location.href);
        button.textContent = 'Ссылка скопирована';
    } catch {
        button.textContent = 'Скопируй адрес из строки браузера';
    }
    setTimeout(() => { button.textContent = original; }, 2200);
}

async function loadProfileFavorites(requestId) {
    const box = document.getElementById('profileFavorites');
    if (!box) return;
    try {
        const mods = await fetchOwnFavoriteMods();
        if (requestId !== profileState.request || !document.getElementById('profileFavorites')) return;
        box.innerHTML = mods.length
            ? `<div class="my-works-grid">${mods.map(createModCard).join('')}</div>`
            : '<div class="profile-empty"><p>В избранном пока пусто. Нажми на закладку на карточке мода.</p></div>';
        paintFavorites();
    } catch (err) {
        console.error('Ошибка загрузки избранного:', err);
        box.innerHTML = '<div class="profile-empty"><p>Не удалось загрузить избранное. Попробуй позже.</p></div>';
    }
}

async function renderProfile(name, tab = 'mods') {
    if (!document.getElementById('profileRoot')) return;
    if (!supabase) { setProfileState('База данных не подключена: заполни js/config.js.'); return; }
    if (!authReady) { setProfileState('Загружаем…'); return; }

    const key = name.toLowerCase();
    const requestId = ++profileState.request;
    if (profileState.key !== key || !profileState.data) {
        setProfileState('Загружаем профиль…');
        try {
            const bundle = await fetchProfileBundle(name);
            if (requestId !== profileState.request) return;
            if (!bundle) {
                profileState.key = '';
                profileState.data = null;
                document.title = HOME_TITLE;
                setProfileState('Пользователь не найден. Возможно, он сменил ник.', true);
                return;
            }
            profileState.key = key;
            profileState.data = bundle;
        } catch (err) {
            if (requestId !== profileState.request) return;
            console.error('Ошибка загрузки профиля:', err);
            setProfileState('Не удалось загрузить профиль. Обнови страницу или попробуй позже.');
            return;
        }
    }
    drawProfile(tab);
}

function renderProfileFromHash() {
    const current = parseRoute();
    if (current.view === 'profile') renderProfile(current.name, current.tab);
}

function openModById(id) {
    const mod = modsCache.get(String(id));
    if (!mod) return;
    fillDetailModal(modToDetailData(mod));
    resetDetailTabs();
    const box = modDetailModal?.querySelector('.modal__box--detail');
    if (box) box.scrollTop = 0;
    openModal(modDetailModal);
}

document.getElementById('profileRoot')?.addEventListener('click', (e) => {
    if (e.target.closest('.mod-card')) { handleModGridClick(e); return; }
    if (e.target.closest('[data-profile-edit]')) { openSettings(); return; }
    const share = e.target.closest('[data-profile-share]');
    if (share) { shareProfile(share); return; }
    if (e.target.closest('[data-profile-upload]')) { uploadBtn?.click(); return; }
    const row = e.target.closest('[data-open-mod]');
    if (row) openModById(row.dataset.openMod);
});

// Имя автора в окне мода ведёт на его профиль
['detailAuthor', 'widgetAuthor'].forEach(id => {
    const el = document.getElementById(id);
    if (!el) return;
    el.classList.add('author-link');
    el.addEventListener('click', () => {
        const name = el.textContent.trim();
        if (!name || name === 'Автор' || name === 'Гость' || name === 'Автором') return;
        closeModal(modDetailModal);
        goToProfile(name);
    });
});

// ==========================================
// ЖИВЫЕ СЧЁТЧИКИ (скачивания, оценки, статус проверки)
// ==========================================
// Основной путь — Supabase Realtime: база сама присылает изменённую строку мода, и счётчики
// обновляются у всех, кто сейчас на сайте. Запасной путь — запрос раз в минуту и при возврате на вкладку
// (работает, даже если Realtime для таблицы mods не включён).

function applyModStats(row) {
    const id = String(row.id);
    const mod = modsCache.get(id);
    if (!mod) return;

    let changed = false;

    const downloads = Number(row.downloads) || 0;
    if (downloads !== mod.downloads) {
        applyDownloadsToUi(id, downloads); // карточки, окно мода и кеш
        changed = true;
    }

    const ratingAvg = Number(row.rating_avg) || 0;
    const ratingCount = Number(row.rating_count) || 0;
    if (ratingAvg !== mod.ratingAvg || ratingCount !== mod.ratingCount) {
        mod.ratingAvg = ratingAvg;
        mod.ratingCount = ratingCount;
        document.querySelectorAll('.mod-card').forEach(card => {
            if (card.dataset.id !== id) return;
            const second = card.querySelectorAll('.stats span')[1];
            if (second) second.textContent = `★ ${formatRating(ratingAvg)}`;
        });
        changed = true;
    }

    if (row.scan_status && row.scan_status !== mod.scanStatus) {
        applyScanResult(id, {
            status: row.scan_status,
            detections: row.scan_detections ?? null,
            engines: row.scan_engines ?? null,
            sha256: row.file_sha256 || ''
        });
    }

    // Страница профиля показывает суммы скачиваний и оценки — перерисуем её
    if (changed && location.hash.startsWith('#user/')) renderProfileFromHash();
}

let liveStatsAt = 0;

async function refreshLiveStats() {
    if (!supabase || Date.now() - liveStatsAt < 20000) return;
    liveStatsAt = Date.now();
    try {
        const { data, error } = await supabase
            .from('mods')
            .select('id, downloads, rating_avg, rating_count, scan_status, scan_detections, scan_engines, file_sha256')
            .order('created_at', { ascending: false })
            .limit(200);
        if (error) throw error;
        data.forEach(applyModStats);
    } catch (err) {
        console.error('Не удалось обновить счётчики:', err);
    }
}

let liveChannel = null;

function startLiveStats() {
    if (!supabase || liveChannel) return;
    liveChannel = supabase
        .channel('mods-live')
        .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'mods' },
            payload => { if (payload.new) applyModStats(payload.new); })
        .subscribe();

    setInterval(() => { if (!document.hidden) refreshLiveStats(); }, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshLiveStats(); });
}

// ==========================================
// АДМИН-ПАНЕЛЬ (#admin)
// ==========================================
// Права проверяет база (функция is_admin и политики), а не этот код: кнопка в меню лишь удобство.
// Все действия идут через функции admin_* в базе, и каждая из них сама проверяет, что вызывает админ.

let isAdmin = false;
let adminChecked = false;

const adminState = {
    tab: 'mods',          // 'mods' | 'users' | 'log'
    filter: 'failed',     // 'failed' | 'pending' | 'banned' | 'all'
    userQuery: '',
    mods: [],
    users: [],
    log: [],
    message: '',
    messageIsError: false
};

const ADMIN_SCAN_LABELS = {
    pending: 'Ждёт проверки', scanning: 'Проверяется', clean: 'Чисто',
    flagged: 'Подозрительный', infected: 'Угроза', error: 'Ошибка проверки'
};
const ADMIN_LOG_LABELS = {
    mod_ban: 'Мод заблокирован', mod_unban: 'Мод разблокирован',
    user_ban: 'Аккаунт заблокирован', user_unban: 'Аккаунт разблокирован',
    scan_clean: 'Мод одобрен', scan_flagged: 'Помечен подозрительным',
    scan_infected: 'Помечен как угроза', scan_reset: 'Проверка запущена заново'
};
const ADMIN_FILTERS = [
    { id: 'failed', label: 'Не прошли проверку', test: m => ['flagged', 'infected', 'error'].includes(m.scanStatus) },
    { id: 'pending', label: 'Ждут проверки', test: m => ['pending', 'scanning'].includes(m.scanStatus) },
    { id: 'banned', label: 'Заблокированные', test: m => m.banned },
    { id: 'all', label: 'Все моды', test: () => true }
];

async function refreshAdminStatus() {
    let result = false;
    if (supabase && currentUser) {
        try {
            const { data, error } = await supabase.rpc('is_admin');
            result = !error && data === true;
        } catch { /* функции может ещё не быть: считаем, что не админ */ }
    }
    isAdmin = result;
    adminChecked = true;
    userMenu?.querySelector('.user-menu__admin')?.classList.toggle('hidden', !isAdmin);
    if (location.hash === '#admin') renderAdmin();
}

function setAdminMessage(text, isError = false) {
    adminState.message = text;
    adminState.messageIsError = isError;
    const box = document.getElementById('adminMessage');
    if (!box) return;
    box.textContent = text;
    box.classList.toggle('hidden', !text);
    box.classList.toggle('is-error', isError);
}

function adminStateHtml(text, withHome = false) {
    return `<div class="admin-empty"><p>${escapeHtml(text)}</p>${withHome ? '<a class="btn btn--primary" style="margin-top:14px" href="#home">На главную</a>' : ''}</div>`;
}

async function loadAdminData() {
    const [modsRes, usersRes, logRes] = await Promise.all([
        supabase.from('mods').select('*').order('created_at', { ascending: false }).limit(500),
        supabase.from('profiles').select('id, username, avatar_url, created_at, banned').order('created_at', { ascending: false }).limit(500),
        supabase.from('moderation_log').select('*').order('created_at', { ascending: false }).limit(50)
    ]);
    if (modsRes.error) throw modsRes.error;
    if (usersRes.error) throw usersRes.error;

    adminState.mods = modsRes.data.map(rowToMod);
    adminState.mods.forEach(m => modsCache.set(m.id, m));
    adminState.users = usersRes.data;
    adminState.log = logRes.error ? [] : logRes.data;
}

async function renderAdmin() {
    const root = document.getElementById('adminRoot');
    if (!root) return;
    if (!supabase) { root.innerHTML = adminStateHtml('База данных не подключена.'); return; }
    if (!authReady || !adminChecked) { root.innerHTML = adminStateHtml('Проверяем доступ…'); return; }
    if (!currentUser || !isAdmin) { root.innerHTML = adminStateHtml('Эта страница доступна только администраторам.', true); return; }

    root.innerHTML = adminStateHtml('Загружаем данные…');
    try {
        await loadAdminData();
        drawAdmin();
    } catch (err) {
        console.error('Ошибка загрузки админ-панели:', err);
        root.innerHTML = adminStateHtml(`Не удалось загрузить данные: ${err.message || err}. Запускали ли supabase-admin.sql?`);
    }
}

function adminModRowHtml(mod) {
    const gradient = gameGradient(mod.game);
    const cover = safeImages(mod)[0];
    const bg = cover ? `url('${cover}') center / cover no-repeat, ${gradient}` : gradient;
    const status = mod.scanStatus || 'clean';
    const report = /^[a-f0-9]{64}$/.test(mod.sha256 || '')
        ? ` · <a href="https://www.virustotal.com/gui/file/${mod.sha256}" target="_blank" rel="noopener">отчёт VirusTotal</a>` : '';
    const detections = mod.scanEngines ? ` · срабатываний: ${mod.scanDetections || 0} из ${mod.scanEngines}` : '';
    const id = escapeHtml(mod.id);

    const actions = [`<button type="button" class="admin-btn" data-admin-action="open" data-id="${id}">Открыть</button>`];
    if (status !== 'clean') actions.push(`<button type="button" class="admin-btn admin-btn--ok" data-admin-action="approve" data-id="${id}">Одобрить</button>`);
    if (status === 'flagged') actions.push(`<button type="button" class="admin-btn admin-btn--danger" data-admin-action="infected" data-id="${id}">Это угроза</button>`);
    if (mod.filePath) actions.push(`<button type="button" class="admin-btn" data-admin-action="rescan" data-id="${id}">Перепроверить</button>`);
    actions.push(mod.banned
        ? `<button type="button" class="admin-btn admin-btn--ok" data-admin-action="unban-mod" data-id="${id}">Разблокировать</button>`
        : `<button type="button" class="admin-btn admin-btn--danger" data-admin-action="ban-mod" data-id="${id}">Заблокировать мод</button>`);

    return `
        <div class="admin-row">
            <div class="admin-row__thumb" style="background: ${bg};"></div>
            <div class="admin-row__main">
                <div class="admin-row__title">
                    <button type="button" data-admin-action="open" data-id="${id}">${escapeHtml(mod.title || 'Без названия')}</button>
                    <span class="admin-badge admin-badge--${escapeHtml(status)}">${escapeHtml(ADMIN_SCAN_LABELS[status] || status)}</span>
                    ${mod.banned ? '<span class="admin-badge admin-badge--banned">Заблокирован</span>' : ''}
                </div>
                <div class="admin-row__meta">
                    <a href="${profileHref(mod.author || '')}">${escapeHtml(mod.author || 'Автор')}</a>
                    · ${escapeHtml(mod.game || 'Игра')} · ${escapeHtml(formatDate(mod.createdAt) || '')}${detections}${report}
                </div>
                ${mod.banned && mod.banReason ? `<div class="admin-row__reason">Причина блокировки: ${escapeHtml(mod.banReason)}</div>` : ''}
            </div>
            <div class="admin-row__actions">${actions.join('')}</div>
        </div>`;
}

function adminModsHtml() {
    const filter = ADMIN_FILTERS.find(f => f.id === adminState.filter) || ADMIN_FILTERS[0];
    const chips = ADMIN_FILTERS.map(f => {
        const count = adminState.mods.filter(f.test).length;
        return `<button type="button" class="${f.id === filter.id ? 'active' : ''}" data-admin-filter="${f.id}">${f.label}<em>${count}</em></button>`;
    }).join('');
    const list = adminState.mods.filter(filter.test);
    return `
        <div class="admin-chips">${chips}</div>
        <div class="admin-list">${list.length ? list.map(adminModRowHtml).join('') : adminStateHtml('В этом списке пусто.')}</div>`;
}

function adminUsersListHtml() {
    const query = adminState.userQuery.trim().toLowerCase();
    const modCount = new Map();
    adminState.mods.forEach(m => modCount.set(m.userId, (modCount.get(m.userId) || 0) + 1));

    const users = adminState.users.filter(u => !query || String(u.username || '').toLowerCase().includes(query));
    if (!users.length) return adminStateHtml('Пользователи не найдены.');

    return users.map(user => {
        const id = escapeHtml(user.id);
        const isSelf = currentUser && user.id === currentUser.id;
        const initial = escapeHtml(getInitials(user.username || '?'));
        const avatar = isSafeAvatarUrl(user.avatar_url)
            ? `<img class="avatar-img" src="${escapeHtml(user.avatar_url)}" alt="">` : initial;
        const action = isSelf ? '' : (user.banned
            ? `<button type="button" class="admin-btn admin-btn--ok" data-admin-action="unban-user" data-id="${id}">Разблокировать</button>`
            : `<button type="button" class="admin-btn admin-btn--danger" data-admin-action="ban-user" data-id="${id}">Заблокировать</button>`);
        return `
            <div class="admin-row admin-row--user">
                <div class="admin-row__avatar">${avatar}</div>
                <div class="admin-row__main">
                    <div class="admin-row__title">
                        <a href="${profileHref(user.username || '')}">${escapeHtml(user.username || 'Без ника')}</a>
                        ${user.banned ? '<span class="admin-badge admin-badge--banned">Заблокирован</span>' : ''}
                        ${isSelf ? '<span class="admin-badge">это ты</span>' : ''}
                    </div>
                    <div class="admin-row__meta">С ${escapeHtml(formatDate(user.created_at) || '—')} · модов: ${modCount.get(user.id) || 0}</div>
                </div>
                <div class="admin-row__actions">${action}</div>
            </div>`;
    }).join('');
}

function adminLogHtml() {
    if (!adminState.log.length) return adminStateHtml('Журнал пока пуст.');
    return `<div class="admin-log">${adminState.log.map(entry => `
        <div class="admin-log__row">
            <span>${escapeHtml(shortDate(entry.created_at))}</span>
            <span>${escapeHtml(ADMIN_LOG_LABELS[entry.action] || entry.action)}</span>
            <span>${escapeHtml(entry.target_label || '')}${entry.reason ? ` <em>· ${escapeHtml(entry.reason)}</em>` : ''}</span>
        </div>`).join('')}</div>`;
}

function drawAdmin() {
    const root = document.getElementById('adminRoot');
    if (!root) return;
    const tabs = [['mods', 'Моды'], ['users', 'Пользователи'], ['log', 'Журнал']];
    let body = '';
    if (adminState.tab === 'users') {
        body = `<input type="search" class="admin-search" id="adminUserSearch" placeholder="Найти по нику" value="${escapeHtml(adminState.userQuery)}">
                <div class="admin-list" id="adminUsersList">${adminUsersListHtml()}</div>`;
    } else if (adminState.tab === 'log') {
        body = adminLogHtml();
    } else {
        body = adminModsHtml();
    }

    root.innerHTML = `
        <div class="admin-head">
            <h1>Админ-панель</h1>
            <p>Модерация модов и аккаунтов. Все действия попадают в журнал.</p>
        </div>
        <div class="admin-tabs">
            ${tabs.map(([id, label]) => `<button type="button" class="${id === adminState.tab ? 'active' : ''}" data-admin-tab="${id}">${label}</button>`).join('')}
        </div>
        <div class="admin-message hidden" id="adminMessage" role="status"></div>
        ${body}`;
    setAdminMessage(adminState.message, adminState.messageIsError);
}

async function adminRun(rpcName, params, successText) {
    setAdminMessage('Выполняем…');
    const { error } = await supabase.rpc(rpcName, params);
    if (error) {
        setAdminMessage(`Не получилось: ${error.message}`, true);
        return false;
    }
    try {
        await loadAdminData();
        drawAdmin();
    } catch (err) {
        console.error('Не удалось обновить список:', err);
    }
    setAdminMessage(successText);
    return true;
}

// Причину блокировки вводят в окне браузера; «Отмена» отменяет действие
function askBanReason(question) {
    const text = window.prompt(question, '');
    return text === null ? null : text.trim();
}

async function handleAdminAction(action, id) {
    const mod = adminState.mods.find(m => m.id === id);
    const user = adminState.users.find(u => u.id === id);
    const title = mod?.title || 'мод';

    if (action === 'open') { openModById(id); return; }

    if (action === 'approve') {
        if (!window.confirm(`Одобрить «${title}»? Мод станет доступен для скачивания.`)) return;
        await adminRun('admin_set_scan_status', { p_mod_id: id, p_status: 'clean', p_reason: null }, `«${title}» одобрен.`);
    } else if (action === 'infected') {
        if (!window.confirm(`Пометить «${title}» как угрозу? Скачивание останется закрытым.`)) return;
        await adminRun('admin_set_scan_status', { p_mod_id: id, p_status: 'infected', p_reason: null }, `«${title}» помечен как угроза.`);
    } else if (action === 'rescan') {
        if (!window.confirm(`Отправить «${title}» на проверку заново?`)) return;
        if (await adminRun('admin_reset_scan', { p_mod_id: id }, `«${title}» отправлен на повторную проверку.`)) queueScan(id);
    } else if (action === 'ban-mod') {
        const reason = askBanReason(`Причина блокировки «${title}» (её увидит автор):`);
        if (reason === null) return;
        await adminRun('admin_ban_mod', { p_mod_id: id, p_banned: true, p_reason: reason || null }, `«${title}» заблокирован.`);
    } else if (action === 'unban-mod') {
        if (!window.confirm(`Разблокировать «${title}»?`)) return;
        await adminRun('admin_ban_mod', { p_mod_id: id, p_banned: false, p_reason: null }, `«${title}» разблокирован.`);
    } else if (action === 'ban-user') {
        const name = user?.username || 'пользователь';
        const reason = askBanReason(`Причина блокировки аккаунта «${name}». Он не сможет загружать моды, писать отзывы и гайды, а его моды скроются из каталога:`);
        if (reason === null) return;
        await adminRun('admin_ban_user', { p_user_id: id, p_banned: true, p_reason: reason || null }, `Аккаунт «${name}» заблокирован.`);
    } else if (action === 'unban-user') {
        const name = user?.username || 'пользователь';
        if (!window.confirm(`Разблокировать аккаунт «${name}»?`)) return;
        await adminRun('admin_ban_user', { p_user_id: id, p_banned: false, p_reason: null }, `Аккаунт «${name}» разблокирован.`);
    }
}

document.getElementById('adminRoot')?.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-admin-tab]');
    if (tab) { adminState.tab = tab.dataset.adminTab; setAdminMessage(''); drawAdmin(); return; }

    const filter = e.target.closest('[data-admin-filter]');
    if (filter) { adminState.filter = filter.dataset.adminFilter; drawAdmin(); return; }

    const action = e.target.closest('[data-admin-action]');
    if (action) handleAdminAction(action.dataset.adminAction, action.dataset.id);
});

document.getElementById('adminRoot')?.addEventListener('input', (e) => {
    if (e.target.id !== 'adminUserSearch') return;
    adminState.userQuery = e.target.value;
    const list = document.getElementById('adminUsersList');
    if (list) list.innerHTML = adminUsersListHtml();
});

// ==========================================
// ИНИЦИАЛИЗАЦИЯ
// ==========================================

populateGameSelects();
renderGamesPage();
initAuth();
renderSavedMods();
startLiveStats();
route(true);
renderHomeGuides();
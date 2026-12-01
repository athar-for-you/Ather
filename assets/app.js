(() => {
  'use strict';

  const root = document.documentElement;
  const themeToggle = document.getElementById('themeToggle');
  const refreshButton = document.getElementById('refreshButton');
  const grid = document.getElementById('presentationsGrid');
  const searchInput = document.getElementById('searchInput');
  const countNumber = document.getElementById('countNumber');
  const noResults = document.getElementById('noResults');
  const loadError = document.getElementById('loadError');

  const config = window.ATHARE_CONFIG || {};
  const metadataCache = new Map();
  let presentations = [];
  let repositoryInfoPromise = null;
  let isLoading = false;
  let lastLoadTime = 0;

  // Restore the visitor's preferred theme; otherwise follow the device setting.
  let savedTheme = null;
  try { savedTheme = localStorage.getItem('athare-theme'); } catch (_) {}
  const initialTheme = savedTheme || (window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  setTheme(initialTheme);

  function setTheme(theme) {
    root.dataset.theme = theme;
    const dark = theme === 'dark';
    themeToggle?.setAttribute('aria-label', dark ? 'تفعيل المظهر الفاتح' : 'تفعيل المظهر الداكن');
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#151b19' : '#f6f7f4');
  }

  themeToggle?.addEventListener('click', () => {
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    try { localStorage.setItem('athare-theme', next); } catch (_) {}
  });

  document.getElementById('yearNow').textContent = new Date().getFullYear();

  function resolveRepository() {
    const configuredOwner = String(config.owner || '').trim();
    const configuredRepo = String(config.repo || '').trim();

    if (configuredOwner && configuredRepo) {
      return {
        owner: configuredOwner,
        repo: configuredRepo,
        branch: String(config.branch || '').trim()
      };
    }

    // GitHub Pages project sites use: owner.github.io/repository-name/
    // User sites use: owner.github.io/ and the repository is owner.github.io.
    const hostMatch = window.location.hostname.match(/^([a-z0-9-]+)\.github\.io$/i);
    if (!hostMatch) {
      throw new Error('REPOSITORY_NOT_CONFIGURED');
    }

    const owner = hostMatch[1];
    const pathParts = window.location.pathname.split('/').filter(Boolean);
    const repo = pathParts.length ? decodeURIComponent(pathParts[0]) : `${owner}.github.io`;

    return { owner, repo, branch: String(config.branch || '').trim() };
  }

  async function githubJson(url) {
    const response = await fetch(url, {
      cache: 'no-store',
      headers: {
        Accept: 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28'
      }
    });

    if (!response.ok) {
      const error = new Error(`GITHUB_HTTP_${response.status}`);
      error.status = response.status;
      throw error;
    }

    return response.json();
  }

  async function getDefaultBranch(repository) {
    if (repository.branch) return repository.branch;
    if (!repositoryInfoPromise) {
      const url = `https://api.github.com/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.repo)}`;
      repositoryInfoPromise = githubJson(url).then(data => data.default_branch || 'main');
    }
    return repositoryInfoPromise;
  }

  function readableFilename(filename) {
    return filename
      .replace(/\.(html?|HTML?)$/, '')
      .replace(/^\d+[-_.\s]+/, '')
      .replace(/[-_]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim() || filename;
  }

  async function getFileDetails(file) {
    const cacheKey = file.sha || `${file.name}:${file.size || 0}`;
    if (metadataCache.has(cacheKey)) return metadataCache.get(cacheKey);

    const fallback = {
      title: readableFilename(file.name),
      description: ''
    };

    if (!file.download_url) {
      metadataCache.set(cacheKey, fallback);
      return fallback;
    }

    try {
      const response = await fetch(file.download_url, { cache: 'force-cache' });
      if (!response.ok) throw new Error(`RAW_HTTP_${response.status}`);
      const source = await response.text();
      const documentNode = new DOMParser().parseFromString(source, 'text/html');
      const title = documentNode.querySelector('title')?.textContent?.trim();
      const description = documentNode.querySelector('meta[name="description"]')?.getAttribute('content')?.trim();
      const details = {
        title: title || fallback.title,
        description: description || ''
      };
      metadataCache.set(cacheKey, details);
      return details;
    } catch (_) {
      metadataCache.set(cacheKey, fallback);
      return fallback;
    }
  }

  function makeCard(item, index) {
    const link = document.createElement('a');
    link.className = 'presentation-card';
    link.href = item.url;
    link.style.animationDelay = `${Math.min(index * 55, 330)}ms`;
    link.setAttribute('aria-label', `فتح العرض: ${item.title}`);

    const top = document.createElement('div');
    top.className = 'card-top';
    const type = document.createElement('span');
    type.className = 'card-type';
    type.textContent = 'PRESENTATION';
    const number = document.createElement('span');
    number.className = 'card-number';
    number.textContent = String(index + 1).padStart(2, '0');
    top.append(type, number);

    const main = document.createElement('div');
    main.className = 'card-main';
    const title = document.createElement('h3');
    title.textContent = item.title;
    main.append(title);
    if (item.description) {
      const description = document.createElement('p');
      description.textContent = item.description;
      main.append(description);
    }

    const bottom = document.createElement('div');
    bottom.className = 'card-bottom';
    const file = document.createElement('span');
    file.textContent = item.filename;
    const arrow = document.createElement('span');
    arrow.className = 'card-arrow';
    arrow.setAttribute('aria-hidden', 'true');
    arrow.textContent = '←';
    bottom.append(file, arrow);

    link.append(top, main, bottom);
    return link;
  }

  function renderCards() {
    const query = (searchInput?.value || '').trim().toLocaleLowerCase('ar');
    const filtered = presentations.filter(item =>
      `${item.title} ${item.filename} ${item.description || ''}`.toLocaleLowerCase('ar').includes(query)
    );

    grid.replaceChildren();
    filtered.forEach((item, index) => grid.append(makeCard(item, index)));
    countNumber.textContent = String(presentations.length).padStart(2, '0');
    noResults.hidden = filtered.length !== 0;
    if (filtered.length === 0) {
      noResults.textContent = presentations.length
        ? 'لا توجد عروض تطابق بحثك.'
        : 'لا توجد عروض بعد. أضف ملفاً بصيغة HTML أو HTM داخل مجلد presentations ثم ارفعه إلى GitHub.';
    }
    grid.hidden = filtered.length === 0;
    grid.setAttribute('aria-busy', 'false');
  }

  function showLoadError(error) {
    loadError.hidden = false;
    if (error.message === 'REPOSITORY_NOT_CONFIGURED') {
      loadError.textContent = 'لم نتمكن من تحديد مستودع GitHub تلقائياً. افتح assets/config.js وأدخل اسم حسابك واسم المستودع، كما هو موضح في README.txt.';
    } else if (error.status === 403) {
      loadError.textContent = 'وصل الموقع إلى حد طلبات GitHub المؤقت أو أن المستودع غير عام. انتظر قليلاً، أو تأكد من أن المستودع Public.';
    } else if (error.status === 404) {
      loadError.textContent = 'لم نعثر على المستودع أو مجلد presentations. تحقق من اسم المستودع والفرع ووجود المجلد على GitHub.';
    } else {
      loadError.textContent = 'تعذّر تحميل قائمة العروض من GitHub. تأكد من إعداد المستودع واتصال الإنترنت ثم أعد المحاولة.';
    }
  }

  async function loadPresentations(force = false) {
    const now = Date.now();
    // Avoid repeated GitHub API requests when focus and visibility events fire together.
    if (isLoading || (!force && now - lastLoadTime < 60_000)) return;
    isLoading = true;
    lastLoadTime = now;
    if (refreshButton) refreshButton.disabled = true;

    try {
      const repository = resolveRepository();
      const branch = await getDefaultBranch(repository);
      const endpoint = `https://api.github.com/repos/${encodeURIComponent(repository.owner)}/${encodeURIComponent(repository.repo)}/contents/presentations?ref=${encodeURIComponent(branch)}`;
      const files = await githubJson(endpoint);
      if (!Array.isArray(files)) throw new Error('INVALID_GITHUB_DIRECTORY');

      const htmlFiles = files.filter(file =>
        file.type === 'file' && /\.(html?|HTML?)$/.test(file.name) && !file.name.startsWith('.')
      );

      const details = await Promise.all(htmlFiles.map(async file => {
        const info = await getFileDetails(file);
        return {
          filename: file.name,
          title: info.title,
          description: info.description,
          url: `./presentations/${encodeURIComponent(file.name)}`
        };
      }));

      presentations = details.sort((a, b) => a.title.localeCompare(b.title, 'ar', { numeric: true }));
      loadError.hidden = true;
      renderCards();
    } catch (error) {
      grid.setAttribute('aria-busy', 'false');
      if (presentations.length === 0) {
        grid.hidden = true;
        countNumber.textContent = '—';
      }
      showLoadError(error);
    } finally {
      isLoading = false;
      if (refreshButton) refreshButton.disabled = false;
    }
  }

  searchInput?.addEventListener('input', renderCards);
  refreshButton?.addEventListener('click', () => loadPresentations(true));

  document.addEventListener('keydown', event => {
    if (event.key === '/' && document.activeElement !== searchInput && !['INPUT', 'TEXTAREA'].includes(document.activeElement?.tagName)) {
      event.preventDefault();
      searchInput?.focus();
    }
    if (event.key === 'Escape' && document.activeElement === searchInput) {
      searchInput.value = '';
      renderCards();
      searchInput.blur();
    }
  });

  loadPresentations(true);
  window.addEventListener('focus', () => loadPresentations());
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) loadPresentations();
  });
  // One directory refresh every five minutes keeps the public GitHub API usage modest.
  window.setInterval(() => {
    if (!document.hidden) loadPresentations(true);
  }, 5 * 60 * 1000);
})();

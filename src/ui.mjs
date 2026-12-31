// Bismillah Ar-Rahman Ar-Raheem. Ash-hadu an laa ilaaha illa-LLAH wahdaHu lasharikalaHu, wa ash-hadu anna Muhammadan Abduhu wa RasooluH. Laa hawla wa laa quwwata illaa biLLAH. HasbiyALLAHU laa ilaaha illaa Huwa, 'alayHi tawakkaltu wa Huwa Rabbul-'Arshil-'Adheem. SubhaanALLAH wa bihamdih, SubhaanALLAHil-'azeem, AlhamduLILLAH, Laa ilaaha illa-ALLAH, wa ALLAHU AKBAR, walaa hawla walaa quwwata illaa biLLAH. Astaghfirullaaha wa atoobu ilayh.
// Uptime Monitor — HTML shells for the dashboard, public status pages, the
// kiosk NOC wall and the 404 page (22 Rojab 1448 AH). The heavy lifting (CSS +
// client JS) lives in src/client/* and is served as static assets; these shells
// only mount the roots and boot the theme before first paint.
const THEME_BOOT = `(function(){try{var t=localStorage.getItem('um-theme');document.documentElement.dataset.theme=(t==='dark'||t==='light')?t:'light';}catch(e){document.documentElement.dataset.theme='light';}})();`;

export function appHtml(css, js) {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Uptime Monitor</title>
<meta name="description" content="Enterprise uptime monitoring: probes, incidents, SLA, status pages.">
<link rel="stylesheet" href="/assets/app.css">
<script>${THEME_BOOT}</script>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' rx='3' fill='%2316a34a'/%3E%3Cpath d='M3 8.5l3 3 7-7' stroke='%23fff' stroke-width='2' fill='none'/%3E%3C/svg%3E">
</head>
<body>
<div id="app" aria-live="polite"></div>
<div id="toasts" class="toasts" aria-live="assertive"></div>
<div id="overlay-root"></div>
<script src="/assets/app.js" defer></script>
</body>
</html>`;
}

export function statusPageHtml(css, js) {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Status — Uptime Monitor</title>
<link rel="stylesheet" href="/assets/app.css">
<script>${THEME_BOOT}</script>
<link rel="icon" href="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'%3E%3Crect width='16' height='16' rx='3' fill='%2316a34a'/%3E%3Cpath d='M3 8.5l3 3 7-7' stroke='%23fff' stroke-width='2' fill='none'/%3E%3C/svg%3E">
</head>
<body class="public-page">
<div id="status-root"></div>
<script src="/assets/status.js" defer></script>
</body>
</html>`;
}

export function kioskHtml(css, js) {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Kiosk — Uptime Monitor</title>
<link rel="stylesheet" href="/assets/app.css">
<script>${THEME_BOOT}</script>
</head>
<body class="kiosk-page">
<div id="kiosk-root"></div>
<script src="/assets/kiosk.js" defer></script>
</body>
</html>`;
}

export function notFoundHtml(css) {
  return `<!doctype html>
<html lang="en" data-theme="light">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Not found — Uptime Monitor</title>
<link rel="stylesheet" href="/assets/app.css">
<script>${THEME_BOOT}</script>
</head>
<body class="public-page">
<main class="nf">
  <h1>404</h1>
  <p>That page does not exist on this Uptime Monitor instance.</p>
  <p><a class="btn" href="/">Go to the dashboard</a></p>
</main>
</body>
</html>`;
}

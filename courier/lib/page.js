// The one HTML page. public/app.js draws every screen inside it.

module.exports = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>DemoShip Courier</title>
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="manifest" href="/app.webmanifest">
<link rel="apple-touch-icon" href="/icon-apple.png">
<meta name="theme-color" content="#FFFFFF">
<link rel="stylesheet" href="/styles.css">
<script type="module" src="/app.js"></script>
</head>
<body>
<div id="app"><noscript>Turn on JavaScript to use this site.</noscript></div>
<div id="print"></div>
</body>
</html>
`;

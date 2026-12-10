// Starts the app as a normal long-running server (local dev, Docker/VPS).
// On Vercel, api/index.js is used instead.
const cfg = require('./config');
const { app, init, portSuffix } = require('./app');
const V = require('./views');

init()
  .then(() => {
    app.listen(cfg.PORT, () => {
      console.log(`${V.APP_NAME} running`);
      console.log(`  Builder:  ${cfg.PROTOCOL}://${cfg.APP_HOST}${portSuffix}`);
      console.log(`  Sites:    ${cfg.PROTOCOL}://<subdomain>.${cfg.ROOT_DOMAIN}${portSuffix}`);
    });
  })
  .catch((e) => {
    console.error('Startup failed:', e.message);
    process.exit(1);
  });

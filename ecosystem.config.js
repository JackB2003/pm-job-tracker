// Optional: run the web page under PM2 (`pm2 start ecosystem.config.js`).
module.exports = {
  apps: [{
    name: 'pm-job-tracker',
    script: 'server.js',
    cwd: __dirname,
    // node:sqlite needs Node 22.13 or newer. If PM2 picks an older Node, point this at a newer one.
    // interpreter: '/path/to/node22/bin/node',
    env: { PORT: 3024 },
  }],
};

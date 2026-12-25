// Start separately under the same Linux account. No secrets in the environment.
module.exports = {
  apps: [
    {
      name: 'ultranote-gateway',
      cwd: require('node:path').resolve(__dirname, '..'),
      script: 'gateway/server.js',
      interpreter: process.execPath,
      instances: 1,
      exec_mode: 'fork',
      watch: false,
      max_restarts: 3,
      restart_delay: 2000,
      env: Object.fromEntries(
        ['ULTRA_GATEWAY_ORIGIN', 'ULTRA_CHROME_ID', 'ULTRA_CHATGPT_REDIRECT', 'ULTRA_REMOTE_CAPTURE'].map(
          (k) => [k, process.env[k] || ''],
        ),
      ),
    },
  ],
};

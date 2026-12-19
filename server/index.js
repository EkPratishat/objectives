import { config } from './config.js';
import { openDb } from './db.js';
import { createApp } from './app.js';
import { createMailer } from './mail.js';
import { autoLock, scheduleJobs } from './jobs/reminders.js';

const db = openDb(config.dbPath);
const mailer = createMailer(config);
autoLock(db, config);
scheduleJobs({ db, config, mailer });

createApp({ db, config }).listen(config.port, () => {
  console.log(`Personal Objectives listening on :${config.port}`);
});

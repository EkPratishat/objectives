import 'dotenv/config';

const env = process.env;

export const config = {
  port: Number(env.PORT || 3000),
  isProd: env.NODE_ENV === 'production',
  dbPath: env.DB_PATH || './data/objectives.db',
  sessionSecret: env.SESSION_SECRET || '',
  mailTransport: env.MAIL_TRANSPORT || 'console',
  smtpUrl: env.SMTP_URL || '',
  mailFrom: env.MAIL_FROM || 'objectives@localhost',
  baseUrl: env.BASE_URL || 'http://localhost:3000',
  year: Number(env.OBJECTIVES_YEAR || 2027),
  lockDate: new Date((env.LOCK_DATE || '2027-01-10') + 'T23:59:59Z'),
  letterRevealDate: new Date((env.LETTER_REVEAL_DATE || '2027-12-15') + 'T00:00:00Z'),
  lateSignupWindowDays: 7,
  midyearRating: { from: '06-15', to: '07-31' },
  yearendRating: { from: '12-15', to: '12-31' },
};

if (config.isProd && !config.sessionSecret) {
  throw new Error('SESSION_SECRET must be set in production (via .env on the server, never committed).');
}

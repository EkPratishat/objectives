import nodemailer from 'nodemailer';

export function createMailer(config) {
  if (config.mailTransport === 'smtp' && config.smtpUrl) {
    const t = nodemailer.createTransport(config.smtpUrl);
    return { send: ({ to, subject, text }) => t.sendMail({ from: config.mailFrom, to, subject, text }) };
  }
  return {
    async send({ to, subject, text }) {
      console.log(`[mail:console] to=${to} subject=${subject}\n${text}\n`);
    },
  };
}

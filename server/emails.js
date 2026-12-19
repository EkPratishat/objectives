// Emails never contain objective content (the server cannot read it).
const sig = (c) => `\n\n— Personal Objectives, part of EkPratishat\nUnsubscribe: ${c.unsubscribeUrl}`;

export const emails = {
  kickoff: (u, c) => ({
    subject: `${c.year}: your objectives are waiting`,
    text:
`Hi ${u.first_name},

You signed up to set your ${c.year} objectives but haven't saved any yet.

Pick one thing that matters to you and make it measurable: what number, by when? One objective is enough to begin, and you can add more until ${c.lockDateText}, when the first version locks.

Open your objectives: ${c.appUrl}` + sig(c),
  }),
  midyear: (u, c) => ({
    subject: `Halfway through ${c.year}: time to rate your objectives`,
    text:
`Hi ${u.first_name},

It's the middle of ${c.year}. Open your objectives, rate each one from 0 to 100 against the target you set in January, and add a one-line reason.

Your original wording is locked on purpose. If your priorities have changed, add a comment under the objective instead. That is how you will see how life moved.

Rate your objectives: ${c.appUrl}

(You will need your hint answer. We can't reset it.)` + sig(c),
  }),
  yearend: (u, c) => ({
    subject: `${c.year} is ending: rate your year and open your letter`,
    text:
`Hi ${u.first_name},

The year is nearly over. Two things are waiting for you:

1. Give each objective a final rating from 0 to 100, honestly, against the target you wrote.
2. If you wrote a "Letter to yourself", it opens on ${c.letterRevealText}.

Open your objectives: ${c.appUrl}` + sig(c),
  }),
};

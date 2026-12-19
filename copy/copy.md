# Copy for review

Landing, signup, objectives guide, rating scale, letter prompt and FAQ are written directly in
`public/index.html` and `public/js/app.js`. Emails are in `server/emails.js`. This file lists the
tone rules and the pieces to review. Edit the source files and keep this list in sync.

## Tone
Warm, direct, practical. Professional wording ("objectives", "corporate practice", "review cycle"). No hype.

## Key lines
- Headline: Don't make a Resolution. Set a measurable Objectives.
- Subhead: A private place to plan 2027, check in mid-year, and see how far you came.
- Privacy promise: encrypted in your browser; nobody, including the site owner, can read it.
- Cost, stated plainly: if you forget your answer, nobody can recover your objectives.

## Hint question guidance (signup page)
- Personal, stable for a year, not on social media, not guessable by friends and family.
- Short phrase of 2+ words. Never put the answer in the question.
- Capitals do not matter.
- Bad: birthday, pet name, "favourite colour".

## Objective-writing guide
- Formula: verb + what + by how much + by when.
- Keep it achievable: early wins build the motivation to continue. The task is not to be the best in a single year.
- Example swaps: Get fitter -> Run 5 km without stopping by 30 Jun 2027; Save more; Sleep better; Learn something new.
- Deadline is optional and must fall in 2027.

## Letter to yourself
Own Seal button and same final date. Locking objectives does not seal it.

## Rating scale (shown next to every rating)
0 nothing/abandoned · 1-25 started, far from target · 26-50 under half · 51-75 over half, target missed ·
76-99 nearly there or met with caveats · 100 target fully met as written. Rate the result, not the effort. Be Honest, you're your own judge.

## Emails (no goal content, ever)
See `server/emails.js`: kickoff, mid-year, year-end. One call to action each.

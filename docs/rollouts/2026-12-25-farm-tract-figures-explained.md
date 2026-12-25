# A tract's figures explained in one closed line

Date: 2026-12-25
Issues: PS-154 (management summaries)
Lane: `zc-ps154-tract-summary`, branch `zc/ps154-exports-build`, on main `07fee183` after the download commits.

## What changed

- In the Tracts tab, a chosen tract's card is followed by one closed line, "Where These Figures Come From", for the newest photo only.  It stays closed until the reader opens it, as the download line does.
- Open, it says only what the card and Summary do not say for that tract: how many squares the live estimate comes from, and the last canopy reading with figures for the tract, with its date and how much of the tract it covers.  Then one line on what was not checked, with a page button that opens Summary at "How Reliable Are the Counts?".
- About sixty words.  Every figure is read from the page's data at draw time.  The line stays open or closed as the reader left it when another tract is chosen.
- The line has the page's own look.  Its heading names no date, because the card above does.  Its arrow is the arrow of the Summary topics, at the right of the line: thin, green, pointing down, and up once the line is open.  The same rule draws the arrow of the download line.

## Review fixes (Claude ZZ.3, December 25)

- A first version had four headed parts.  The lead asked for as few words as possible, since most of it was already on the card or under Summary.
- Pictures of the joined page at three sizes showed three things the specs could not.  A filled triangle at the left pointed left once a line was open.  The date in the heading wrapped onto a second line at every size.  The button looked like plain words, because the rules that give the download list its plain buttons reached it.  Both lines now share the rule that draws the Summary topics' arrow, the date is gone from the heading, and the button is a page button with the name of the topic it opens.

## Verification

`site/tests/farm-e2e/tract-summary.spec.ts` reads every figure from the page's data for all six tracts, and checks the link, the open state kept across tracts, and the narrow phone.  One spec reads the arrow the browser draws after each line's heading, closed and open, and holds it equal to the arrow of the Summary topic; it also checks that the words stop short of the arrow's place at the right, and that the button's outline equals that of the page's "All Tracts" button.  Pictures of the line at the three sizes were read by eye as well.

The whole farm suite on the three profiles, on this branch: 416 passed, 79 skipped, none failed.

## Not done

- The line is for the newest photo only.  Another date keeps the card as it was.
- On the narrowest phone the heading wraps to two lines, as the Summary topics do there, with the arrow at the right.

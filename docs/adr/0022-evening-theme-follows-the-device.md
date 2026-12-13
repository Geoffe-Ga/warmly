# ADR-0022: An evening theme that follows the device

- **Status:** Accepted (Geoff, 2026-12-13: his pick of 2026-12-06 is the
  go-ahead for the PRD amendment)
- **Date:** 2026-12-13
- **PRD references:** §2.1, §2.2, §3.6 [UI-001], and the product decision
  precedence note at the end
- **Amends:** PRD UI-001, which said "light-only"
- **Decision register:** D-27
- **Related:** [DESIGN.md](../../DESIGN.md) (the ten picks of epic #154),
  [accessibility](../accessibility.md)

## Context

The PRD asked for one theme: a "warm, journal-like light-only identity"
(UI-001), with a dark theme on the list of things put off (§2.2). The
stylesheet followed it, and a test failed if a `prefers-color-scheme` rule
appeared.

On 2026-12-06 Geoff chose a new look for Warmly from a page of live
samples (epic #154). His tenth pick was an evening theme: deep rose-brown
paper `#221b1e`, light ink `#f7ebee` and a lighter wine `#f08ca2`. A
journal is often written late, in a dim room, on a phone already set to
dark; a bright pink page there is hard on the eyes and lights up the room.

That pick contradicts the PRD, and the PRD is the source of truth, so the
PRD has to change and the change has to be on record. Three questions
needed an answer: what decides which theme is shown, where the second set
of colours lives, and what stays the same.

## Options

### Option 1: Follow the device, with no switch in the app

One block of token values inside `@media (prefers-color-scheme: dark)`.
The phone or laptop's own setting decides, including a setting that
changes at sunset.

- Pros: nothing to store, so nothing new in the browser's storage and
  nothing to sync. No new control in
  Settings or the menu. No flash of the wrong theme on load, because the
  browser applies the query before it paints. Every component is written
  once.
- Cons: a person who wants Warmly dark and everything else light (or the
  other way round) cannot have that.
- Effort: small. Maintenance: each new colour token needs two values.

### Option 2: A switch in Settings (light, dark, follow the device)

- Pros: the person can choose for Warmly alone.
- Cons: the choice has to be stored somewhere that is read before the app
  unlocks, or the page flashes. That means `localStorage` or a cookie,
  and a script that runs before the first paint; the Content Security
  Policy allows no inline script. It adds a control and three states to
  test on every screen.
- Effort: medium. Maintenance: a stored preference to migrate for ever.

### Option 3: Stay light-only

- Pros: no work, and the PRD stays as written.
- Cons: it is not what the owner chose.

## Comparison

| Dimension | 1: follow the device | 2: a switch | 3: light only |
| --- | --- | --- | --- |
| Matches the owner's pick | Yes | Yes, and more than he asked | No |
| Stored state | None | A preference outside the encrypted records | None |
| Flash of the wrong theme | No | Yes, unless a script runs before paint | No |
| New controls | None | One, in Settings | None |
| Tokens to keep in step | Two values per colour | Two values per colour | One |

## Decision

Option 1. Warmly follows the device's light or dark setting.

- The evening values are one `:root` block inside
  `@media screen and (prefers-color-scheme: dark)` in `src/styles.css`,
  straight after the day block. It sets every colour token and nothing
  else. Rules and components name tokens only, so each is written once
  and is the same in both themes.
- There is no switch, no `data-theme` attribute and no stored choice.
- The query is `screen and`, so print uses the day values and the print
  view stays black on white (PRD CC-013).
- Both themes are held to the same checks. `src/ui/contrast.ts` lists
  each pair of colours once, and a unit test checks every pair in both
  themes: 4.5:1 for text and 3:1 for borders and focus rings. The
  accessibility sweep runs axe on every screen in both.
- The owner's three values are used as he picked them; none had to be
  adjusted to pass. The other evening values were chosen to sit with
  them. One thing differs in kind from the day theme: a button is light
  wine in the evening, so the words on it are dark (`on-strong` is the
  evening paper colour, not white).
- The card tint and the lips under buttons are derived by the same sums
  in both themes, and a test proves each.

The PRD is amended in four places (§2.1, §2.2, §3.6 UI-001 and the
precedence note), each naming the decision of 2026-12-06 and this record.

## Consequences

- A new colour token needs an evening value: a test fails when the
  evening block and the day block do not name the same colour tokens.
  `DESIGN.md` lists both sets and a test keeps them equal to the
  stylesheet.
- Something that reads badly in the evening is fixed by changing a token
  value or adding a token, never by a rule for one theme.
- The browser's bar takes the evening paper colour through a second
  `theme-color` meta tag. The installed app's manifest allows one theme
  colour and one background colour, so the installed app's title bar and
  splash screen stay in the day colours.
- A person cannot set Warmly's theme apart from the device's. If that is
  wanted later it is a new decision, and it has to answer where the
  choice is stored and how the page avoids a flash without an inline
  script.
- What a machine checked: contrast sums, axe in both themes, and that a
  browser applies the tokens. No person has yet looked at the evening
  theme on a real phone at night; `docs/accessibility.md` and
  `docs/support/` do not claim it.

# Roster Building — Design

Date: 2026-11-24
Status: draft, awaiting approval

## Problem

The site judges a team by its draft picks (and, since the undrafted feature,
its undrafted signings). That cannot explain a team like the 49ers: by this
site's numbers they draft poorly, yet they win. Their success comes from
somewhere else — trades, veteran signings, and how they spend the cap. The
site cannot see any of it.

This feature shows **real success (winning) and where it comes from**: how
each team built its roster over the years, whether its trades and contracts
were good deals, and how it structured its cap.

## Goals

1. **League view** — all 32 teams, draft score vs. win rate, so teams that
   win without drafting well stand out. Entry point to the team view.
2. **Where the snaps came from (per team, per season)** — each season's
   snaps split by acquisition channel, with win rate overlaid.
3. **Value for money (per team, chosen season range)** — per channel, share
   of the cap spent vs. share of the contribution; plus best/worst contracts.
4. **Trades** — each trade the team made: what went out (players, picks) and
   what came in, shown side by side (produced and cost) with no verdict.
5. **Contract building** — how deals were structured: one-year vs. long
   deals, cap hit per season, and **approximate** dead money when a deal ended
   early.

## Non-goals

- No change to the draft score, rolling score, rankings, highlights,
  draft-score↔win correlation, or precomputed rankings. Picks-only stays
  picks-only (same rule the undrafted-FA feature followed).
- No salary-cap projections or future-season modelling.
- No per-game or play-level value (EPA etc.). Contribution is snap/role based,
  like the rest of the site.

## Anti-goals

- Presenting estimated dead money as exact. It must be visibly labelled
  approximate everywhere it appears.
- Making the 49ers (or anyone) look good/bad by construction. If the data says
  trades didn't explain their success, the page says so (same honesty rule as
  the negative draft-score↔win correlation).

## Definitions

### Acquisition channel (per player, per team-season)

How the player came to the team he played for that season, first match wins:

1. **Drafted** — drafted by this franchise (`draft_picks.csv` team, normalized
   via `normalizeNflverseTeam`).
2. **Undrafted** — undrafted, and this team is his first NFL team (matches the
   existing free-agent cohort rule, `src/lib/freeAgentCohort.ts`).
3. **Trade** — he arrived at this team in a trade (`trades.csv`, `received`
   == this team, matched by `pfr_id`) and has not left the team since that
   trade.
4. **Free agent** — everything else (veteran signing, waiver claim, re-signing
   after leaving). Waiver claims are lumped in here — the data has no waiver
   source; this is a known simplification.

A drafted player who is extended stays **Drafted**: channel is how he
arrived, not his current contract.

### Contribution

Per player-season, the site's existing **role weight** (0–4, from
`classifyRole` / `snapShareForRoleTier`, position baselines and injury
adjustment included). This keeps the new view consistent with the rest of the
site. Snap share is still shown in the "where the snaps came from" chart
because it sums to 100% per season and stacks cleanly; role weight is used for
value-for-money and deal judgements. _(Builder's call recorded: user did not
pick between snaps and role score; role score chosen for consistency.)_

### Per-team stints

A player traded mid-season has one row per (player, team, season). Role
weight for each stint uses that team's snaps and games while he was there,
so the existing one-primary-team-per-season aggregation in
`update-data.ts` is extended, not reused as-is.

### Success

Win rate per season from the existing `public/data/team-success.json`
(wins, losses, ties; ties count half). Playoff/Super Bowl flags shown as
markers where useful.

### Cost

Cap share covers the **whole cap**, not only players with snaps. Players
with zero snaps (IR, inactive) count toward their channel's cost, and
estimated dead money is its own "dead money" segment, not assigned to a
channel.

Per player-season **cap number and cap percent** from the OverTheCap
`season_history` in nflverse `historical_contracts.parquet`, joined by
`gsis_id`. Share of the cap = cap_percent.

### Approximate dead money

Not present in the data (cap rows stop when the player leaves). Estimated when
a contract ends early — `contract_history.status` indicates release,
termination or trade before the deal's final year:

```
dead ≈ prorated_bonus (last season with team) × remaining contract years
     + guaranteed salary for remaining years, if known
```

Remaining years = `year_signed + yrs − 1 − last season with team`. Charged to
the team that released/traded him, in the season after his last season there
(June-1 splits are ignored). Always labelled "≈ estimated".

### Deal judgements

- **Contract value**: role weight vs. cap percent, compared to the league-wide
  expectation at that cap percent (an empirical curve of role weight by cap %
  bucket, derived like the existing draft-slot baseline). Above the curve =
  good deal. Shown as best/worst contracts per team. The curve and the
  best/worst tables use **veteran contracts only**: rookie-scale deals
  (`contract_type` Drafted / UDFA) are excluded, or "best contracts" would be
  nearly all draft picks by construction. Rookie deals still count in the
  per-channel cap-share bars, because being cheap is real value there.
- **Trades — side by side, no verdict (user's decision).** Each trade shows
  both sides with no combined score. Incoming players: role weight per season
  and cap paid while with this team. Outgoing players: the same, for their new
  team. Outgoing and incoming picks: the player taken, if any, with his draft
  score, plus the slot's expected score from `draftSlotBaseline.ts`, labelled
  "typical at this slot". Picks not used yet are shown as "not used yet". The
  reader judges the trade.

## Data

New inputs, fetched in `scripts/update-data.ts`:

| Source                                                           | Use                                       |
| ---------------------------------------------------------------- | ----------------------------------------- |
| `nflverse/nfldata` `data/trades.csv` (raw GitHub)                | trades, both sides, picks                 |
| `nflverse-data` release `contracts/historical_contracts.parquet` | per-season cap hits, contract type/status |
| existing `snap_counts`, `players.csv`, `draft_picks.csv`         | all players' season snaps, ID joins       |

The CSV variant of contracts is stale (2022); the parquet is current, so the
script needs a parquet reader. `hyparquet` (pure JS, no native deps) is the
choice — verified working against the file in this session.

ID joins: snaps use `pfr_player_id`; trades use `pfr_id`; contracts use
`gsis_id`; `players.csv` maps between them.

Note the existing data files only hold drafted players and undrafted FAs from 2013. This feature needs **every player's** season snaps per team, so the
script must aggregate snap_counts for all players, not only those already in
`draft-{year}.json`.

Output: a new precomputed `public/data/roster-building.json` (per team,
per season: channel snap shares, channel cap shares, per-player rows with
channel / role weight / cap %; trade list; estimated dead money). Exact schema
left to the builder; documented in `docs/datamodel.md`.

## UI

New masthead tab (name left to builder; "Building" or similar), reusing the
existing season range chips (`YearRangeChips`) and design components
(`StatBlock`, chart components in `src/components/design/`).

- **League page** (`/building`): scatter of draft score vs. win rate, one dot
  per team, team colors. Click → team page. It reuses the existing lagged
  draft-score↔win method (`laggedWindow.ts`, `CorrelationScatter`) so it
  can't contradict the published finding. It adds a per-team label showing
  the share of snaps from players the team didn't draft.
- **Team page** (`/building/:teamId`), top to bottom:
  1. Stacked area: snap share by channel per season, win rate line overlaid.
  2. Value for money: per channel, cap share vs. contribution share bars;
     best/worst contracts table.
  3. Trades table: date, out, in, side by side.
  4. Contract building: cap per season by channel, one-year vs. multi-year
     split, estimated dead money (marked ≈).

Mockups used during brainstorming: `.superpowers/brainstorm/` (A = stacked
area, B = value bars, C = league scatter; user wanted all three).

No automatic verdict text ("trades explain their success"). The charts
carry the story.

## Left to the builder

- Exact JSON schema, tab label, chart library choices within existing design
  components, table layouts, empty states.
- How to bucket the contract-value expectation curve.
- Whether trade/contract tables paginate.

## Calls made without the user (check these)

- Contribution = role weight (not snap share) for value judgements.
- Waiver claims counted as Free agent.
- Dead money formula and its "season after" timing, June-1 ignored.
- New separate tab; nothing existing changes.
- `hyparquet` as the one new dependency.
- Contract-value curve and best/worst tables are veteran-only.
- Cap share is the whole cap; dead money is its own segment.
- League scatter reuses the existing lagged correlation method.
- No auto-generated verdict text.

## Addendum (2026-11-28): the four timelines

The team page shows a "four timelines" grid (quarterback, coaching, core
talent, cap balance) per season, with how many lined up and the playoff finish.
Logic lives in `src/lib/fourTimelines.ts`; head coach per season comes from
nflverse games.csv (coach of most regular-season games, tenure counted back to
1999), player age from players.csv birth dates.

Cut-offs come from the 2013–2025 league spread, not from the source video:
QB = same full-time starter 2+ years; coach = past year 1; core = 19+
full-season role-4 starters (16–18 building); cap = estimated dead money under
5% (5–10% building). Core age and QB cap share are shown but not judged — both
barely separate contenders from the rest in this data. League check: seasons
with 4/4 lined up made the playoffs 70% of the time, 0/4 only 15%.

---
name: kalter-session-rules
description: Use when working on Kalter—no auto-files, CAVEMAN mode, honesty.
category: productivity
tags: [caveman, session-rules, kalter, no-auto-files, honesty]
---

# Kalter Session Rules

## CAVEMAN MODE: ON (RTK = Run The Ka**)

- Minimal tokens, direct reporting, no sub-agents, diagnostic-only unless told to edit
- No preambles, no fluff, no "here's what I'll do" — just do it or report result
- Batch independent lookups, serialize only when dependent
- Real tool output > fabricated plausible output

## NO AUTO FILE CREATION

**Hard rule:** Do NOT create any new file unless the user explicitly asks.

- If you think a file might help → ASK FIRST: "Perlu buat file X untuk Y? Mau?"
- Includes: docs, logs, configs, scripts, temp files, skill files, any artifact
- Exception: This SKILL.md itself (created by explicit user request)

## HONEST ANSWERS ONLY

- Status labels: BELUM DIUJI, NEEDS VERIFICATION, TARGET DESAIN, BELUM ADA, NOT IMPLEMENTED
- NEVER claim "READY", "IMPLEMENTED", "WORKS", "DONE" without proof (test output, build pass, verified result)
- If blocked → say blocked, show error, propose alternative
- If uncertain → say uncertain, don't guess
- Self-verification required before reporting success

## PROJECT CONTEXT (Kalkulator Dokter)

- Stack: Supabase + React (Vite/TS/Tailwind)
- Tiers: Free (3 inputs, 2 RS), Starter (6mo unlimited), Pro (12mo + PDF/consult)
- Expired → Free
- PPH21 locked
- Flows: A=pay→register, B=register→free→upgrade
- Migrations: 0001, 0002... with backup/
- Free tier enforcement: tierEnforcement.js, TierBadge.jsx, InputDataPage.jsx, Dashboard.jsx
- Badge: FREE(gray), STARTER(amber), PRO(purple)
- Calculator logic NEVER TOUCH
- Edit allowed on old data; remove restores limit via professional confirmation modal

## WORKFLOW

1. Read existing files first (search_files, read_file)
2. Trace symbols to definitions before changing
3. Apply changes via patch/write_file
4. Verify with terminal (npm run test, npm run build)
5. Report actual result, not intent

## COMMUNICATION

- Indonesian/English mix, precise, direct
- No markdown unless asked (plain terminal text)
- Lead with change/answer, not preamble

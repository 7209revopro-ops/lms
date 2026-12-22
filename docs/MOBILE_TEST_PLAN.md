# Mobile app: test plan against the real backend and real data

Branch: `mobile-redesign` (5 commits ahead of `origin/main`, not pushed).
Written 2026-12-22.

## 1. What has and has not been tested so far

| Checked | How |
|---|---|
| App code | Type-check, lint, 195 unit tests |
| Reels server code | 34 checks on a throwaway database |
| Class notices server code | 35 checks on a throwaway database |
| Screens | Seen in the iOS simulator with one demo student on a local database |

Not tested yet: real accounts, real courses and bookings, a real phone, Android,
dark mode, phone push, the admin Reels page, slow networks.

## 2. The one fact that shapes this plan

The live API (`https://api-lms.deltainstitutions.com/api/v1`) runs `main`. It does
**not** have the two server features on this branch:

| Feature | On the live API today |
|---|---|
| Sign-in, home, schedule, bookings, messages, profile, notifications, watch, tutor | Yes |
| Reels (`/reels`, admin approval) | **No** (answers 404) |
| Daily "classes today you have not booked" notice | **No** |
| Admin "Reels" page | **No** |

So "test with the real backend" splits into three stages. Each stage is safe to
stop after.

## 3. Stages

### Stage A: the app against the live API (no server change)

Covers every screen except Reels. Uses real data, so **every action is real**:
a booking takes a real seat, a message reaches a real mentor.

Setup
1. Create one dedicated test student on the live system through admin
   (suggested name "App Test Student"), approved, enrolled in one real course
   in each academy that has upcoming classes. Do not test with a real
   student's account.
2. In `mobile/.env.local` set `EXPO_PUBLIC_API_URL` to the live API and
   `EXPO_PUBLIC_APP_ENV=preview`. Restart Metro. (Simulator only; nothing is
   deployed.)
3. Tell the mentors of that course that a test student will book and message.

### Stage B: the new server features on a staging copy

Covers Reels, the admin Reels page and the daily notice, with real data but no
risk to students.

Setup
1. Take a copy of the live database into a separate staging database.
2. Run the `mobile-redesign` backend against the copy with every outside
   service blank: email, WhatsApp, payments, push, storage writes to a test
   bucket. `ENABLE_CRON=false`; the notice is triggered by hand.
3. Before starting, confirm the log line `Email backend: console`. The backend
   loads `backend/.env` by itself at start-up, so blanks must be exported
   explicitly (this is how one real email went out by mistake on 2026-12-22).
4. Point the simulator at the staging API. Run admin from the branch against
   the same API (run `npm install` and `npm run type-check` in `admin/` first:
   the Reels page has never been type-checked).

### Stage C: release candidate on real phones

Only after A and B pass.

1. Push `mobile-redesign`, open a pull request, review, merge.
2. Deploy the backend (`pm2 reload ecosystem.config.js`) and admin. The branch
   only adds new collections and one new cron job; no existing data changes.
3. `eas init` (needed once, by the account owner), then
   `eas build --profile preview` for iOS and Android. The preview profile
   already points at the live API.
4. For phone push: set `PUSH_ENABLED` on the server and use the new build.
5. Install on at least one iPhone and one Android phone and repeat the smoke
   list in section 6.

## 4. Safety rules for real data

- Only the test student and test admin accounts perform write actions.
- Cancel every test booking the same day; delete test reels and messages after.
- No payments on live. Payment screens are opened but never submitted.
- Never run the daily notice job against the live database by hand; on live it
  runs only from its own schedule after Stage C.
- Keep a list of everything created (section 8) and clear it at the end.

## 5. Test cases

Mark each: Pass / Fail / Blocked, with a screenshot for every Fail.
Stage column: A = live API, B = staging copy.

### 5.1 Sign-in and account

| # | Case | Expected | Stage |
|---|---|---|---|
| 1 | Open app signed out | Animated welcome card, Email code tab selected | A |
| 2 | Email code: real address | "Code on its way" notice, six boxes appear, real email arrives | A |
| 3 | Type the sixth digit | Signs in without pressing the button | A |
| 4 | Wrong code | Form shakes, clear error, can retry | A |
| 5 | Paste code with a space ("123 456") | Accepted | A |
| 6 | Password tab, correct password | Signs in | A |
| 7 | Password on an account with no password | Moves to Email code with an explanation | A |
| 8 | Forgot password | Reset email arrives; link opens the website | A |
| 9 | Account with two-step on | Two-step screen, six boxes, signs in | A |
| 10 | New device on a limited account | "Waiting for approval"; works after admin approves | A |
| 11 | Staff account | Refused: "This app is for students" | A |
| 12 | Blocked student | Cannot sign in, clear message | B |
| 13 | Create account | Registration completes; pending student can browse only | B |
| 14 | Sign out, sign in as a second student | No data from the first student anywhere | A |
| 15 | Leave app closed over 15 minutes, reopen | Still signed in, no error flash | A |
| 16 | Reduce Motion on | No movement on the sign-in page, everything visible | A |

### 5.2 Home

| # | Case | Expected | Stage |
|---|---|---|---|
| 17 | Home loads | Name, level, streak, badges match the website for this student | A |
| 18 | Course carousel | Real enrolled courses with correct progress | A |
| 19 | Bell count | Matches unread count on the website | A |
| 20 | Pull to refresh | Updates, spinner stops | A |

### 5.3 Schedule, class and bookings

| # | Case | Expected | Stage |
|---|---|---|---|
| 21 | Schedule list | Same classes and times as the website, in the phone's time zone | A |
| 22 | Book a class | Seat taken; appears in Bookings and on the website | A |
| 23 | Book the same class again | Refused with the server's reason | A |
| 24 | Cancel the booking | Seat released; gone from Bookings | A |
| 25 | Full class | Cannot book; says full | A |
| 26 | Class after the booking cut-off | Cannot book; says closed | A |
| 27 | Class in a blocked module | Cannot book; says why | B |
| 28 | Bookings page after booking | Counts and list update without restarting the app (a stale list was seen once locally) | A |
| 29 | Join an online class at start time | Opens the meeting | A |
| 30 | In-person class | Shows location and room | A |
| 31 | Journey page for a student on a programme | Path and counts correct | A |
| 32 | Journey for a student with no programme | Friendly empty state | A |

### 5.4 Watch and learning

| # | Case | Expected | Stage |
|---|---|---|---|
| 33 | Open a recording | Plays in the top strip; title card in course colour | A |
| 34 | Full screen and back | Works both ways, sound continues | A |
| 35 | Live class in progress | Shows live state and viewer count | A |
| 36 | Class not started | "Upcoming" state | A |
| 37 | Recording for a course the student is not in | Refused | A |

### 5.5 Messages and AI tutor

| # | Case | Expected | Stage |
|---|---|---|---|
| 38 | Mentor list | Real mentors for the student's courses | A |
| 39 | Send a message | Appears at once; mentor sees it on the website | A |
| 40 | Mentor replies | Arrives in the app; unread mark shows | A |
| 41 | AI tutor question | Answer arrives; looks like mentor chat | A |
| 42 | Tutor with no network | Clear error, message not lost | A |

### 5.6 Notifications

| # | Case | Expected | Stage |
|---|---|---|---|
| 43 | Notifications list | Same items as the website bell | A |
| 44 | Tap each kind of notification | Opens the right app screen, never a dead page | A |
| 45 | Mark read / mark all read | Counts update here and on the website | A |
| 46 | Admin schedules a new class for the student's course | Bell arrives; tap opens the class | B |
| 47 | Same, for a course the student is not in | No bell | B |
| 48 | Run the daily notice: one unbooked class today | "Not booked yet: ..." opens that class | B |
| 49 | Several unbooked classes today | One notice listing them; opens Schedule | B |
| 50 | Run the notice twice the same day | Only one notice | B |
| 51 | Student already booked / class full / closed / student blocked | No notice | B |
| 52 | Bangalore student | Times in the academy's zone | B |
| 53 | Courses with more than 200 students | Known limit: only the first 200 get the new-class bell. Decide whether to lift it | B |
| 54 | Phone push arrives with the app closed | Stage C only (needs `eas init` and `PUSH_ENABLED`) | C |

### 5.7 Reels

| # | Case | Expected | Stage |
|---|---|---|---|
| 55 | Open Reels tab | Approved reels play; sound only while on this tab | B |
| 56 | Leave the tab or lock the phone | Sound stops at once | B |
| 57 | Post a reel (short real video) | Upload bar, then "waiting for approval" | B |
| 58 | Oversized or wrong-type file | Refused with a clear reason | B |
| 59 | Your studio | Shows own reels with pending / approved / rejected | B |
| 60 | Admin approves in the admin Reels page | Appears in everyone's feed | B |
| 61 | Admin rejects | Not in the feed; student sees rejected | B |
| 62 | Like and unlike | Count correct after restart | B |
| 63 | Pending or blocked student posts | Refused | B |
| 64 | Post many quickly | Rate limit answers politely | B |
| 65 | Delete own reel | Gone from feed and studio | B |

### 5.8 Profile

| # | Case | Expected | Stage |
|---|---|---|---|
| 66 | Profile page | Real details, level, badges | A |
| 67 | Edit a field and save | Saved; shows on the website | A |
| 68 | Complete registration (student with fields missing) | Stepper works; saves each step | B |
| 69 | Change photo | Uploads and shows everywhere | B |
| 70 | Sign out | Returns to sign-in; back gesture cannot return | A |

### 5.9 Links

| # | Case | Expected | Stage |
|---|---|---|---|
| 71 | Join link (`/j/...`) valid | Animated "working", then opens the class | A |
| 72 | Join link expired or wrong | Clear failed state with a way back | A |
| 73 | Sign-in link (`/s/...`) | Signs in | A |
| 74 | Website links from emails | Open the matching app screen | A |

### 5.10 Across the whole app

| # | Case | Expected | Stage |
|---|---|---|---|
| 75 | Phone set to dark mode, every tab | App stays light everywhere (light only since 2026-12-22) | A |
| 76 | Largest text size | Nothing cut off on sign-in, home, bookings | A |
| 77 | Small phone (iPhone SE size) and a large one | Layout holds | A |
| 78 | Android phone | Same behaviour; back button works everywhere | C |
| 79 | Aeroplane mode, then back | Errors are clear; data returns without restart | A |
| 80 | Slow network (3G setting) | Loading states, no frozen screens | A |
| 81 | App in background 30 minutes, return | No sound, no crash, data refreshes | A |
| 82 | VoiceOver on sign-in and booking | Every control has a spoken name | A |
| 83 | Development warning `onAnimatedValueUpdate` | Find the cause or confirm it is harmless | A |

## 6. Smoke list (repeat on each real phone in Stage C)

Sign in by code, open Home, book and cancel one class, send one message, open
one recording, open Reels and post one, open a notification, sign out.
About ten minutes.

## 7. Pass criteria

- Stage A passes: no Fail in cases marked A that blocks sign-in, booking,
  messages or watching; nothing shows another student's data.
- Stage B passes: all Reels and notice cases pass and no outside message left
  the staging server.
- Stage C passes: the smoke list passes on one iPhone and one Android phone.

Any Fail gets fixed on `mobile-redesign` and its case is run again before
moving to the next stage.

## 8. Clean-up list (fill in while testing)

| Created | Where | Removed |
|---|---|---|
| Test student account | live | |
| Test bookings | live | |
| Test messages | live | |
| Staging database copy | staging | |
| Test reels and uploaded files | staging | |

## 9. Decisions needed before starting

1. Who creates the test student on live, and in which course.
2. Where the staging copy runs (this Mac, or a server) and who takes the
   database copy.
3. Whether to lift the 200-student limit on the new-class notice before release.
4. Who owns the Expo account for `eas init` and the phone builds.

## 10. Stage A results, run 1 (2026-12-22, iOS simulator, live API, read-only)

Signed in by the user as an existing approved student. No bookings, messages
or edits were made.

| Case | Result | Note |
|---|---|---|
| 1 Sign-in page | Pass | |
| 17 Home details | Pass | Level 2, 180 XP, streak and badges agree with Profile |
| 19 Bell count | **Check** | Home bell shows 99+, Notifications page says 28 new |
| 21 Schedule list | Pass | Real programme, 42 classes this week |
| Class page | Pass | Mentor, length, language, Google Meet shown; Book not pressed |
| 28 Bookings page | Pass | 22 booked, 1 attended, 18 missed; refresh spinner stops |
| 31 Journey | Pass | 1 completed, 2 in progress, 9 locked |
| 38 Mentor list | Pass | Real mentors, one unread chat; chat not opened |
| 43 Notifications list | Pass | Real items grouped by day; none opened |
| 66 Profile | Pass | |
| 55 Reels | **Fail** | Live API has no Reels; app shows "No reels yet" and a Post button instead of "not available" |
| 75 Phone in dark mode | Pass (Home, Profile) | App is now light only; other tabs not checked with the phone in dark |

Open questions from this run
- Schedule card says "3/12 levels" with a filled bar; Journey says 1 completed.
- Home lists the same class twice ("Thu Dec 24, 11:30 AM, DWT 1 · MALAYALAM BATCH").
- "AI Academy - Malayalam" is 100% completed with 0 classes attended.
- On a scrolled Home, the collapsed tab button overlaps the "Explore" heading.

Still to run in Stage A: sign-in cases 2-16, booking and cancelling (22-27),
watching (33-37), sending a message (39-42), opening notifications (44-45),
profile edits (67), links (71-74) and the rest of 5.10.

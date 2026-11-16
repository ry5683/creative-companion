# Creative Companion

A local, single-user web app that helps a wedding photographer turn a wedding
they photographed into reviewed marketing drafts. "Creative Companion" is a
temporary project name.

The photographer stays in control throughout: they confirm the facts, edit
every draft, and approve before anything can be exported. Nothing is published
by the app.

## What Milestone 1 does

1. Create a wedding project.
2. Add up to 12 photos.
3. Enter confirmed wedding details and your own creative notes.
4. Generate a proposed wedding narrative with an AI provider.
5. Review and edit the narrative, then approve it.
6. Generate an Instagram carousel concept with captions, and a blog draft,
   both from the approved narrative.
7. Edit them.
8. Approve, then copy or download the approved drafts as Markdown.

## Run it

Requires Node.js 22 or later.

```bash
npm install
cp .env.example .env.local   # then add your ANTHROPIC_API_KEY
npm run dev                  # http://localhost:3000
```

Without a key the app runs in **demo mode**: a built-in placeholder writer
rearranges what you typed so the whole workflow can be tried offline. The
screen says so clearly.

## Checks

```bash
npm run typecheck   # TypeScript
npm run lint        # ESLint
npm test            # automated tests (Vitest)
npm run build       # production build
npm run check       # all four in order
```

## How facts are kept separate from AI suggestions

- **Confirmed details** (green, "Confirmed by you") are the only things drafts
  may state as fact. **Creative notes** (blue, "Your words") are your own
  account of the day.
- The AI is instructed never to invent names, places, vendors, dates, numbers
  or quotes, and to say which details, notes and photos each paragraph of the
  narrative drew on.
- After generation, and as you edit, the app flags any capitalised name or
  number in a draft that does not appear in your details, notes, photo
  descriptions or project name. Flagged items are listed under the draft as
  "Not in your confirmed details or notes". You can edit them out or confirm
  them as fact. Nothing is removed silently.
- Drafts are labelled "AI draft, not yet reviewed", "Edited by you" or
  "Approved by you". Editing an approved draft withdraws its approval.
- Generating again never replaces an edited or approved draft without asking.

The flagging is a simple text check, not a fact checker. It will miss an
invented name that is the lone first word of a sentence, numbers written as
words, and false statements that use only known words ("it rained"). Read
every draft before approving it.

## Privacy and data

- Projects and photos are stored only on this computer, in `data/`, which is
  git-ignored. Delete the folder to delete everything.
- Photos are resized in the browser before upload and re-encoded as JPEG,
  which removes embedded metadata such as GPS location.
- **When you generate a draft with a real AI key, the project's confirmed
  details, notes, photo descriptions and the photos themselves (all of them,
  downscaled) are sent to Anthropic's API.** The blog draft is written from
  the approved narrative and details only; photos are not sent for it.
- Before using real client material, check Anthropic's current API terms for
  how long request data is retained and whether it is used for training, and
  make sure your client contract allows sending images to a third-party
  processor. Until then use synthetic or explicitly authorised media.
- The API key lives in `.env.local`, is read only on the server, and is never
  sent to the browser or committed.
- The app is meant to run on `localhost`. It has no accounts or access
  control, so do not deploy it or expose it to a network.

## How the code is organised

| Path | What it holds |
| --- | --- |
| `src/lib/types.ts` | The data model. Photos and context carry a `source` field (`"manual"` today) so editor imports can be added later. |
| `src/lib/store.ts` | Storage. The only file that knows projects are JSON files; swap it to change persistence. |
| `src/lib/service.ts` | Workflow rules: what may be generated, edited and approved, and parsing of AI output. |
| `src/lib/prompts.ts` | The text sent to the AI. |
| `src/lib/verify.ts` | The unconfirmed-name-and-number check. |
| `src/lib/ai/` | Provider interface, the Anthropic provider and the mock provider. |
| `src/app/api/` | Thin HTTP routes over the service. |
| `src/components/` | The screens. |
| `tests/` | Automated tests. |
| `docs/experiment-0/` | Consent form and prompt template for customer testing. |

## Not in this milestone

Lightroom or DaVinci Resolve integrations, screen monitoring or recording,
native apps, direct social publishing, analytics, accounts, deployment.

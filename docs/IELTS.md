# IELTS

The platform prepares students for IELTS alongside PTE. All four sections are
practised task by task under `/practice/ielts`, in Academic or General
Training, and every result is reported as a band from 0 to 9.

| Section | Task types | Marked by |
|---|---|---|
| Listening | Completion, multiple choice, matching, plan/map labelling, short answer | Answer key, then the Listening band table |
| Reading | TRUE/FALSE/NOT GIVEN, YES/NO/NOT GIVEN, matching headings, matching information, matching features, sentence endings, completion, diagram labelling, multiple choice, short answer | Answer key, then the Academic or General Training band table |
| Writing | Task 1 Academic, Task 1 General Training, Task 2 | AI assessor on the four public criteria |
| Speaking | Part 1 interview, Part 2 cue card, Part 3 discussion | Transcription, then AI assessor on the four public criteria |

Bands are study estimates, not official IELTS results.

---

## Content policy — read this first

**Every passage, recording script, question and sample answer in the bank is
original to Globify.** IELTS past papers and the Cambridge IELTS practice books
are copyrighted by Cambridge University Press & Assessment and UCLES, and many
of their passages are themselves licensed from other publishers. They must not
be copied, adapted or closely paraphrased into this product, which is sold.

They may be used — and were used — as a **reference** for format: the mix of
task types, passage length, the wording of rubrics, word limits, the pace of a
recording and the level of difficulty. A rubric such as "Write ONE WORD AND/OR
A NUMBER for each answer" is the standard instruction for a task type and is
fine to use; a passage, script, question set or answer key is not.

If you commission content, give the writer this section.

---

## Where content lives

```
content/ielts/
  reading-academic.json      Academic Reading passages and their question sets
  reading-general.json       General Training Reading texts and their question sets
  listening-*.json           Listening scripts and their question sets
  speaking.json              Part 1 topics, Part 2 cue cards, Part 3 discussions
  writing.json               Task 1 (Academic and General Training) and Task 2 prompts
```

`npm run db:seed` builds every file into question rows and upserts them, so
editing a file and re-seeding updates the live bank. The six original Writing
prompts in `prisma/seed-data/ielts.ts` are seeded alongside.

```bash
npm run content:ielts:check     # validate every file, no database needed
npm run content:media           # build Listening recordings and figures (see below)
npm run db:seed                 # write the bank to the database (development)
npm run content:ielts:import    # write only the IELTS bank (a live database)
```

On a database with real students, use `content:ielts:import` rather than the
seed: it touches only the IELTS question types and questions, keeps each
question's status, and never replaces a recording or figure an administrator
uploaded.

The check is strict on purpose. It is the gate every item passes before it is
written, and it fails — naming the file and item — when:

- a typed answer is longer than the word limit, or does not occur in the
  passage (Reading) or the script (Listening);
- a letter answer is not in the list, or a heading or sentence ending is used
  twice;
- a template or diagram does not hold exactly one gap per item, numbered in
  order;
- a TRUE/FALSE/NOT GIVEN answer is anything else;
- two items would get the same question code.

It cannot judge whether a NOT GIVEN really is not given, or whether a wrong
option is really wrong. Every item therefore carries an `explanation` that
locates the evidence, and a reviewer should read those.

---

## File formats

Each file is a JSON object with a `kind`. The schemas are in
[`src/lib/exams/ielts/bank.ts`](../src/lib/exams/ielts/bank.ts); this is the
readable version.

### Tasks (Reading and Listening)

A task is one group of numbered questions under one rubric — "Questions 1–6"
on the paper. It becomes one practice question. Items are numbered from 1
automatically.

```jsonc
{
  "typeCode": "IELTS_READING_TFNG",
  "items": [
    {
      "text": "Rooftop hives are now common in many European cities.",
      "answer": "TRUE",
      "explanation": "Paragraph A: 'rooftop hives now common in many large cities across Europe'."
    }
  ]
}
```

| Field | Use |
|---|---|
| `typeCode` | One of the Reading or Listening codes in `src/lib/exams/ielts/question-types.ts` |
| `items` | 2–14 items. Each has `answer` and `explanation`; most have `text` |
| `answer` | A string, or an array of accepted alternatives for typed answers (`["10", "ten"]`). For a Choose TWO item, the two letters |
| `maxWords`, `allowNumber` | Typed answers only. `1` + `false` is "ONE WORD ONLY"; `1` + `true` is "ONE WORD AND/OR A NUMBER"; `2` + `true` is "NO MORE THAN TWO WORDS AND/OR A NUMBER" |
| `bank`, `bankTitle` | The shared list for matching tasks: `[{ "id": "A", "text": "…" }]`. Headings use `i`, `ii`, `iii` … |
| `allowReuse` | A bank entry may answer more than one item ("You may use any letter more than once") |
| `template`, `templateTitle` | Notes, table, summary or flow-chart text with `{{1}}`, `{{2}}` … gaps; items then have no `text` |
| `figure` | Map, plan or diagram for labelling tasks — see below |
| `instructions` | Overrides the standard rubric, which is otherwise written for you |
| `difficulty`, `isPremium` | Override the passage or recording |

How each type is answered:

| Type | Items | Answer |
|---|---|---|
| `TFNG`, `YNNG` | statements | `TRUE` / `FALSE` / `NOT GIVEN`, or `YES` / `NO` / `NOT GIVEN` |
| `MATCHING_HEADINGS` | `"Paragraph B"` … | heading id; `bank` must have more headings than items |
| `MATCHING_INFORMATION` | pieces of information | paragraph letter; the bank is the passage's paragraph letters unless given |
| `MATCHING_FEATURES`, `LISTENING_MATCHING` | statements or items | bank letter (people, places, options) |
| `SENTENCE_ENDINGS` | sentence beginnings | bank letter (the endings) |
| `READING_COMPLETION`, `LISTENING_COMPLETION` | with `template`: none; otherwise a sentence containing one `___` | the missing words |
| `SHORT_ANSWER` | questions | the words |
| `READING_DIAGRAM_LABEL` | none (the figure holds `{{n}}` gaps) | the label words |
| `MCQ` | question + `options` A, B, C, D (5+ for Choose TWO, with `"choose": 2`) | letter, or two letters |
| `LISTENING_MAP_LABEL` | place names | the letter on the plan |

Template lines:

```
# Heading
- bullet with a {{1}} gap
| Column | Column |          table rows; the first row is the header
| Monday | {{2}} |
-> flow-chart step with a {{3}} gap
plain line
```

### Figures

Plans, maps and labelled diagrams are rectangles on a grid of up to 16 × 12
cells, drawn by [`src/lib/content/plans.ts`](../src/lib/content/plans.ts).

```jsonc
"figure": {
  "title": "Riverside Park",
  "columns": 10, "rows": 6,
  "areas": [
    { "x": 0, "y": 0, "w": 3, "h": 2, "label": "Car park", "tone": "path" },
    { "x": 3, "y": 0, "w": 2, "h": 2, "label": "A" },
    { "x": 5, "y": 0, "w": 2, "h": 2, "label": "{{1}}" }
  ],
  "captions": [{ "x": 5, "y": 6, "text": "Main gate" }],
  "compass": true
}
```

A single capital letter is a target for map labelling. `{{n}}` is a gap for
diagram labelling. Anything else is printed as a name. Tones: `building`,
`room`, `green`, `water`, `path`, `plain`.

### Reading passages

```jsonc
{
  "kind": "reading",
  "passages": [{
    "id": "urban-bees",              // lower-case-hyphenated, unique; becomes the question code
    "title": "The return of the city bee",
    "variant": "ACADEMIC",           // or GENERAL_TRAINING
    "difficulty": "MEDIUM",
    "tags": ["environment"],
    "labelled": true,                // A, B, C … beside each paragraph
    "paragraphs": ["…", "…"],
    "isPremium": false,
    "tasks": [ /* 1–4 tasks */ ]
  }]
}
```

Each task on a passage becomes its own practice question that shows the
passage. Academic passages run to roughly 750–950 words. General Training
Section 1 is several short everyday texts (labelled A, B, C …); Section 2 is
workplace texts; Section 3 is one longer general-interest text.

### Listening recordings

```jsonc
{
  "kind": "listening",
  "recordings": [{
    "id": "sports-centre-booking",
    "title": "Booking a sports course",
    "part": 1,                       // 1 social conversation, 2 social monologue,
                                     // 3 academic conversation, 4 academic lecture
    "difficulty": "EASY",
    "intro": "You will hear a woman phoning a sports centre to book a course.",
    "speakers": [{ "name": "Receptionist", "voice": 1 }, { "name": "Caller", "voice": 0 }],
    "turns": [{ "speaker": "Receptionist", "text": "Good morning, Westfield Sports Centre…" }],
    "tasks": [ /* 1–3 tasks */ ]
  }]
}
```

Voice `0` is a man, `1` a woman, `2` a second man. Write numbers the way they
should be heard: "fifteen pounds" or "15 pounds", "half past nine" rather than
"9.30", and spell names out as the speaker would ("that's P-A-R-K-E-R").
Every task on a recording shares the recording.

### Speaking

```jsonc
{
  "kind": "speaking",
  "items": [
    { "id": "hometown", "typeCode": "IELTS_SPEAKING_PART1", "title": "Your hometown",
      "questions": ["Where is your hometown?", "…"] },
    { "id": "useful-skill", "typeCode": "IELTS_SPEAKING_PART2", "title": "A useful skill",
      "cueCard": { "topic": "Describe a useful skill you learned as an adult.",
                   "bullets": ["what the skill is", "how you learned it", "how long it took"],
                   "closing": "and explain why it has been useful to you." },
      "questions": ["Do you still use this skill?"],
      "tips": "…", "sampleAnswer": "…" },
    { "id": "learning-skills", "typeCode": "IELTS_SPEAKING_PART3", "title": "Learning skills",
      "questions": ["…"] }
  ]
}
```

### Writing

```jsonc
{
  "kind": "writing",
  "items": [
    { "id": "cinema-visits", "typeCode": "IELTS_WRITING_TASK1_ACADEMIC", "title": "Cinema visits",
      "prompt": "The chart below shows …. Summarise the information by selecting and reporting the main features, and make comparisons where relevant.\n\nWrite at least 150 words.",
      "chart": { "type": "bar", "title": "…", "unit": "millions", "categories": ["…"], "series": [{ "name": "…", "values": [] }] },
      "sampleAnswer": "…" }
  ]
}
```

Academic Task 1 figures use the chart shapes in
[`src/lib/content/charts.ts`](../src/lib/content/charts.ts): `bar`, `line`,
`pie`, `table` and `process`. The figure's data is also passed to the assessor
in words, so it can judge whether the answer reports it accurately.

---

## Media

Listening recordings and figures are built once and committed under
`public/media/questions`, like the PTE bank:

```bash
npm run content:media               # build anything missing
npm run content:media -- --force    # rebuild everything
```

Recordings use OpenAI text-to-speech when `AI_SPEECH_API_KEY` is set and the
Windows speech engine otherwise; `ffmpeg` must be on `PATH`. The Windows voices
are American and plainly synthetic — fine for practice, but rebuild with
OpenAI (or replace with studio recordings) before treating the Listening bank
as finished. Changing a script means rebuilding its recording with `--force`.

---

## How marking works

**Reading and Listening** are marked item by item against the key in
`src/lib/exams/ielts/tasks.ts`. Case, surrounding punctuation and a thousands
separator are ignored; spelling is not. An answer is right only if it matches
an accepted answer. A leading "the", "a" or "an" is forgiven when the answer
still fits the word limit with it; otherwise an answer that adds a word beyond
the limit is wrong — as on the paper. A Choose TWO item earns one mark per
correct letter. The rate
of correct answers is scaled to 40 questions and converted with the band table
for the section (and, for Reading, the variant), in
`src/lib/exams/ielts/bands.ts`.

**Writing** goes to the AI assessor with the prompt and, for Academic Task 1,
the figure's data. An under-length answer cannot score above band 5 for Task
Achievement / Response.

**Speaking** recordings are transcribed, then assessed on the four criteria.
Pronunciation is inferred from the transcript and the recording's pace, and the
feedback says so.

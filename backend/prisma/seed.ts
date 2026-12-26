import "dotenv/config";
import { PrismaClient } from "@prisma/client";
import bcrypt from "bcryptjs";
import { buildExcerpt, calculateReadingTime, slugify } from "../src/lib/text";

const prisma = new PrismaClient();

const DEMO_PASSWORD = "password123";

function daysAgo(days: number, hour = 9): Date {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() - days);
  date.setUTCHours(hour, 0, 0, 0);
  return date;
}

const people = [
  {
    key: "maya",
    name: "Maya Chen",
    username: "maya_chen",
    email: "maya@inkwell.dev",
    bio: "Staff engineer writing about software that ages well. Distributed systems, developer tools, and the quiet craft of maintenance.",
  },
  {
    key: "jonas",
    name: "Jonas Reyes",
    username: "jonas_reyes",
    email: "jonas@inkwell.dev",
    bio: "Product designer turning messy workflows into calm interfaces. I write about the details users feel but rarely mention.",
  },
  {
    key: "priya",
    name: "Priya Nair",
    username: "priya_nair",
    email: "priya@inkwell.dev",
    bio: "Indie builder shipping small software for a living. Notes on scope, pricing, and staying in the game long enough to learn.",
  },
  {
    key: "theo",
    name: "Theo Almeida",
    username: "theo_almeida",
    email: "theo@inkwell.dev",
    bio: "ML engineer exploring retrieval, evaluation, and honest AI product demos. Skeptical by default, curious by choice.",
  },
  {
    key: "amara",
    name: "Amara Okafor",
    username: "amara_okafor",
    email: "amara@inkwell.dev",
    bio: "Engineering manager writing about teams, feedback, and growing technical leaders without losing the craft.",
  },
] as const;

type PersonKey = (typeof people)[number]["key"];

const img = (id: string) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=1600&q=80`;

interface SeedArticle {
  key: string;
  author: PersonKey;
  title: string;
  excerpt?: string;
  cover: string;
  tags: string[];
  daysAgo: number;
  views: number;
  published: boolean;
  content: string;
}

const articles: SeedArticle[] = [
  {
    key: "quiet-cost-hidden-coupling",
    author: "maya",
    title: "The Quiet Cost of Hidden Coupling",
    cover: img("photo-1518770660439-4636190af475"),
    tags: ["Software Architecture", "Engineering", "Backend"],
    daysAgo: 4,
    views: 2840,
    published: true,
    content: `Most systems don't become hard to change in one dramatic rewrite. They become hard to change through a hundred reasonable decisions that quietly tie one part of the codebase to another.

The coupling is rarely obvious in a diagram. It hides in a shared column name, a background job that assumes a specific queue order, or a frontend that knows exactly how an error message is worded. Everything works — until someone needs to change one piece without breaking another.

## Coupling is about the shape of change

When I review a system, I ask a simpler question than "is this clean architecture?" I ask: **what happens when this one requirement changes?**

If the answer is "we update three services and a cron job," then those pieces are coupled, no matter how many interfaces sit between them. The interfaces describe the call graph. They don't describe the change graph.

A useful exercise is to take the last five product changes and trace which files they touched. You'll often find the same small group of modules in every diff. That's your real architecture, and it's worth designing around.

## Three places coupling hides

1. **Shared data ownership.** Two services reading and writing the same table feel efficient at first. Later, neither team can migrate a column safely because nobody knows the full contract.
2. **Implicit ordering.** One job writes a record and another assumes it will be there a second later. That assumption lives in someone's head until it becomes a production incident.
3. **Leaky error vocabularies.** When the UI checks for a specific backend error string, copy changes become API changes.

## Make the boundaries observable

You don't need a grand re-platforming to reduce coupling. Start by making assumptions visible:

- Give each table a single owning module. Other modules ask the owner; they don't reach in.
- Replace timing assumptions with explicit events or polling with a clear contract.
- Return typed error codes from the API, and keep human-readable messages on the client.

Here's a small example I use in code reviews. Instead of exporting a raw database row to the rest of the app, expose a function that names the use case:

~~~ts
// Before: every caller knows how billing status is stored.
const account = await db.account.findUnique({ where: { id } });
if (account?.stripeState === "active_v2") {
  // ...
}

// After: storage details stay behind one boundary.
const entitlement = await billing.getEntitlement(accountId);
if (entitlement.canPublish) {
  // ...
}
~~~

The second version isn't clever. It's simply easier to change when the billing provider does.

## The goal is not independence

Some teams chase decoupling until every service is an island, then spend their days rebuilding the coordination they removed. The goal isn't independence for its own sake. It's **locality of change**: when a requirement moves, the code that must move with it lives close together.

That usually means fewer boundaries than people expect, drawn more carefully than people expect.

Next time you finish a feature, look back at the diff. If a tiny change required edits in five distant places, don't just celebrate that it shipped. Write down the hidden assumption that forced it, and break one of them before the next feature arrives.`,
  },
  {
    key: "designing-for-the-second-visit",
    author: "jonas",
    title: "Designing for the Second Visit",
    cover: img("photo-1561070791-2526d30994b5"),
    tags: ["Design", "Product", "UX"],
    daysAgo: 3,
    views: 1960,
    published: true,
    excerpt:
      "First impressions get all the attention. But products are won on the second visit, when the novelty is gone and only the workflow remains.",
    content: `First impressions get all the attention. The launch animation, the empty state illustration, the carefully crafted onboarding. But products are won on the second visit, when the novelty is gone and only the workflow remains.

On the first visit, people explore. On the second, they arrive with a job to do.

## The novelty budget

Every new product gets a small allowance of patience. People will forgive a confusing navigation once because they're still orienting themselves. On the second visit, that patience is gone. They expect to remember where things are — and they expect the product to remember too.

This is why features that test well in a demo can feel exhausting in daily use. A demo rewards discovery. A tool rewards recall.

When we designed the reading list for a publishing tool, the first version asked people to choose a folder every time they saved a story. It tested beautifully in a 15-minute session. In week two, it was the most cited annoyance in support tickets. We replaced the folder picker with a default list and an undo action. Usage of the list tripled.

## Design for the returning self

A few questions I now ask before shipping any core flow:

- **What will the user already know next time?** If the answer is "everything," remove a step.
- **What will they have forgotten?** Names, shortcuts, and locations. Keep those visible until they're obviously learned.
- **What changed since their last visit?** Show it in context, not in a changelog modal.

The last one is underrated. Returning users don't need a tour; they need a gentle signal that the thing they rely on is still where they left it — and a clear marker when it isn't.

## Empty states are for the second visit too

Most empty states are written for someone who has never used the product: "Create your first project!" But the most important empty states are caused by returning users who have finished, archived, or deleted something.

> An empty state should always answer two questions: why is this empty, and what is the smallest useful next action?

For a finished reading list, the useful next action might be "Browse recent stories" rather than "Add a story." For a cleared inbox, it's often closure — nothing to do here.

## Small memory, big calm

The best returning-user experiences feel like walking into a room where someone left the light on for you. The cursor is where you stopped. The draft is still there. The filter you chose yesterday was remembered, but the "new since last time" divider is honest.

None of these details are flashy. They don't screenshot well. But they're the difference between a product people admire and a product people open every morning.

Design the first visit for delight. Design the second visit for trust.`,
  },
  {
    key: "what-running-a-tiny-saas-taught-me-about-scope",
    author: "priya",
    title: "What Running a Tiny SaaS Taught Me About Scope",
    cover: img("photo-1499750310107-5fef28a66643"),
    tags: ["Indie Hacking", "Startups", "Product"],
    daysAgo: 2,
    views: 2410,
    published: true,
    content: `Two years ago I shipped a small tool for freelance designers to collect feedback on work in progress. It makes a little over $2,000 a month. It has also taught me more about product than any roadmap I've ever written.

The first lesson arrived before I had a single customer: my idea of "small" was still three products wearing a trench coat.

## The feature that felt essential

The original scope included client portals, version comparison, automated reminders, and invoicing. Every item sounded reasonable on its own. Together they required four different mental models from a user who just wanted to know which logo direction to pick.

I cut everything except one flow: share a link, collect timestamped comments, mark a decision. Revenue started after I removed features, not after I added them.

## Charge earlier than feels comfortable

I waited five months to ask for money. I told myself I needed a proper billing portal and a polished pricing page first. What I actually needed was a price and a payment link.

The first five customers paid through a simple hosted checkout with a note that said "monthly, cancel anytime." Nobody complained about the lack of a pricing calculator. In fact, the conversations that followed taught me which plan limits mattered and which ones I had invented out of habit.

My rule now: **a willingness to pay is the fastest usability test.**

## Scope creep usually looks like customer service

The dangerous requests aren't the big ones. Big requests are easy to decline because they clearly belong to a different product. The dangerous requests are small and reasonable:

- "Could this also export to PDF?"
- "Can my client edit a comment after posting?"
- "Is there a way to see this by project?"

Each takes an afternoon. Each also adds a promise you now have to keep. I keep a simple spreadsheet with three columns: request, who asked, and what they'd stop using if I charged $10 more for it. The last column is a blunt instrument, but it keeps me honest.

## Systems that survive a boring life

The business only works because it is boring to operate. One small Postgres database, one background worker, one static frontend. I get paged roughly once a quarter, and it's almost always a certificate or a filled-up disk.

Before I shipped, I assumed scale was the hard part. The hard part is Tuesday. The hard part is answering the same question kindly for the fourth time and realising the product should answer it instead.

## What I'd tell myself at the start

1. **Sell the single moment of value.** For me, that's a designer opening the link and seeing "2 approved, 1 needs changes" without a meeting.
2. **Make refunds and cancellations easy.** It reduces the emotional weight of charging and builds trust faster than any guarantee badge.
3. **Keep a changelog customers can read.** Not a commit log. A short note in plain language about what changed and why.

I still don't know if this is a "real" business. It pays for its own tools, a nice dinner each month, and the freedom to build the next thing on my own terms. For now, that's enough — and it's more than any feature ever gave me.`,
  },
  {
    key: "rag-is-a-retrieval-problem",
    author: "theo",
    title: "RAG Is a Retrieval Problem Before It's a Model Problem",
    cover: img("photo-1620712943543-bcc4688e7485"),
    tags: ["AI", "Machine Learning", "Backend"],
    daysAgo: 1,
    views: 3120,
    published: true,
    content: `When a retrieval-augmented assistant gives a bad answer, the instinct is to blame the model. Swap the prompt, try a bigger model, add a few more instructions. Sometimes that helps. More often, the model was handed the wrong context and did its best with it.

Before touching generation, instrument retrieval.

## Start with a question you can grade

"We want better answers" is not a test. Write twenty real questions from your users and the passages that should answer each one. Even a rough spreadsheet beats vibes.

For each question, compute two numbers:

- **Recall@k:** did the right passage show up in the top *k* results?
- **Answer faithfulness:** given the retrieved passages, does the response avoid claims not supported by them?

If recall@6 is 55%, no amount of prompt engineering will take you to a reliable product. Fix the index first.

## Chunking is a product decision

The default move is to split documents every 500 tokens with a 50-token overlap. That is a reasonable baseline, not a strategy.

Look at your content:

- Contracts and policies have clauses. Split on section boundaries and keep headings attached.
- Support docs have question-shaped sections. Duplicate the page title into each chunk.
- Code needs context. A function without its file path and imports is a rumour.

I keep a small metadata record with every chunk: source, section, updated time, and permission scope. The last one matters more than people expect. A perfect retrieval across a permission boundary is a security incident, not a win.

## Hybrid search is usually worth it

Embeddings are excellent at meaning and surprisingly bad at identifiers. Ask for error code \`PG-0042\` or a product called "Atlas" and lexical search often wins outright.

A simple hybrid setup:

~~~sql
-- Conceptual shape: combine dense and lexical candidates, then fuse ranks.
WITH dense AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY embedding <=> $1) AS rank
  FROM chunks ORDER BY embedding <=> $1 LIMIT 40
),
lexical AS (
  SELECT id, ROW_NUMBER() OVER (ORDER BY ts_rank(tsv, query) DESC) AS rank
  FROM chunks, websearch_to_tsquery('english', $2) AS query
  WHERE tsv @@ query LIMIT 40
)
SELECT id, 1.0 / (60 + rank) AS score FROM dense
UNION ALL
SELECT id, 1.0 / (60 + rank) AS score FROM lexical
ORDER BY score DESC LIMIT 10;
~~~

Reciprocal rank fusion is a few lines and rarely loses to a learned reranker on small datasets. Add a reranker only when you can measure the gain.

## Ground the answer in evidence

The generation prompt should make it easy for the model to stay honest. I pass numbered sources and ask for inline citations. If the context doesn't contain an answer, the assistant should say so and suggest what to search for instead.

Then I log the retrieved source IDs with every response. That one field turns "the bot was wrong" into a debugging session with a trail.

## The demo-to-product gap

A demo needs one happy path. A product needs to be trustworthy when the answer is "I don't know." Most of that trust is earned before the model speaks: better retrieval, explicit permissions, and a habit of measuring what actually came back.

Try this on your next RAG project: freeze the generation prompt for a week. Spend the time on retrieval evaluation instead. You'll be surprised how many "model problems" disappear.`,
  },
  {
    key: "best-engineers-ask-better-questions",
    author: "amara",
    title: "The Best Engineers I've Managed Ask Better Questions",
    cover: img("photo-1522071820081-009f0129c71c"),
    tags: ["Leadership", "Engineering Management", "Career"],
    daysAgo: 0,
    views: 1480,
    published: true,
    content: `The strongest engineers on my teams are not the fastest typists or the ones with the most impressive conference talks. They are the people who ask better questions before, during, and after the work.

That sounds soft. In practice, it's one of the most measurable skills I've seen.

## Questions that change the work

A junior engineer might ask, "Should this endpoint return a list?" A stronger question is, "Who needs this list, how often, and what will they do when it's empty?" The first question gets an answer. The second one changes the design.

I've started listening for three kinds of questions in design reviews:

1. **Questions about the user's moment.** What is the person doing right before and right after this screen?
2. **Questions about failure.** What does the user see when the dependency is slow, not down? What is the repair path?
3. **Questions about reversibility.** If this assumption is wrong in three months, how expensive is it to change our minds?

None of these require a title. They require curiosity and a little patience.

## Model the questions you want to hear

Managers often say "ask questions" and then reward the opposite in meetings. We celebrate decisive answers and get annoyed when someone slows a room down. If you want better questions, make them visible.

On my current team we keep a short "open questions" section in every design doc. It stays there after approval. When an incident happens, we go back and check which question we skipped. That habit has taught us more than any postmortem template.

## Psychological safety is a practical input

People don't ask questions they expect to be punished for. This isn't only about being nice. A team where someone can say "I don't understand why this is safe" catches expensive mistakes early.

A few small behaviours help:

- Thank people for asking questions in reviews, including the ones that feel obvious.
- Never answer a question with "we already discussed this." Answer it again, briefly, and link the context.
- Publish your own uncertainties. When I write a doc now, I mark the parts I'm least confident about in bold.

## What I look for in interviews

I used to evaluate candidates mostly on the solution they produced. I still care about that, but I now pay more attention to how they navigate ambiguity. Do they restate the problem? Do they separate assumptions from facts? Do they ask a question that makes me think?

A candidate who says "I'd like to check what happens when payment succeeds but the callback is retried" is demonstrating more seniority than one who simply names a queue.

## Questions are a form of ownership

When someone asks a sharp question in a meeting, they're taking responsibility for the outcome. They're saying: I care whether this works in the real world badly enough to risk looking uninformed for a moment.

That's the trait I want more of on every team. Not certainty. Not volume. Just the habit of poking gently at the parts everyone else walked past.`,
  },
  {
    key: "postgres-is-probably-enough",
    author: "maya",
    title: "Postgres Is Probably Enough",
    cover: img("photo-1558494949-ef010cbdcc31"),
    tags: ["PostgreSQL", "Backend", "Databases"],
    daysAgo: 11,
    views: 4270,
    published: true,
    content: `Every few weeks a team asks whether they should add a new datastore. A search engine, a queue, a cache, a document store. Sometimes the answer is yes. Far more often, the workload fits comfortably inside the PostgreSQL instance they already operate.

Postgres is not a silver bullet. It is, however, an unusually good default — and defaults are what let a small team spend its attention on the product.

## Things Postgres already does well

- **Transactions and constraints.** The feature you forgot to enforce in application code can still be enforced by the database.
- **JSONB.** Semi-structured documents when you need them, queryable and indexable next to your relational data.
- **Full-text search.** Not Elasticsearch, but excellent for thousands to millions of documents with sane relevance needs.
- **Queues.** \`SELECT ... FOR UPDATE SKIP LOCKED\` handles a surprising amount of background job traffic.
- **Row-level security.** Useful when tenants share tables and you want defence in depth.

## A queue you can debug

Before reaching for a broker, consider whether a jobs table would do. It keeps jobs visible with the same SQL you already use, and backups include them for free.

~~~sql
CREATE TABLE jobs (
  id BIGSERIAL PRIMARY KEY,
  kind TEXT NOT NULL,
  payload JSONB NOT NULL,
  run_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  claimed_at TIMESTAMPTZ,
  attempts INT NOT NULL DEFAULT 0,
  last_error TEXT
);

CREATE INDEX jobs_ready_idx ON jobs (run_at) WHERE claimed_at IS NULL;
~~~

A worker claims a batch inside a short transaction, commits, then does the work outside the transaction. This is not a fit for every workload, but for thousands of jobs per minute with modest latency needs it is refreshingly easy to reason about.

## When to reach for something else

I add another system when at least one of these is true:

1. **The access pattern is genuinely different.** Vector search at large scale, analytics over billions of rows, sub-millisecond cache reads under heavy fan-out.
2. **The failure domains need to be separate.** A runaway report query shouldn't slow checkout.
3. **The operational cost is lower than the feature cost.** A managed service that removes a week of work is a fine trade.

Notice that "it feels more scalable" is not on the list. Premature distribution trades a problem you can measure for a set of problems you can only imagine.

## The discipline is in the queries

Most "Postgres got slow" stories are really "we added an index after the incident" stories. A few habits prevent them:

- Run \`EXPLAIN (ANALYZE, BUFFERS)\` on every query that touches a growing table.
- Index for the filters and ordering you actually use, then delete unused indexes.
- Keep transactions short and never call an external API inside one.
- Watch connection counts; use a pooler when running on serverless compute.

Postgres will not carry a poorly designed system forever. But it will carry a well-understood one much further than most teams expect. Start there, measure honestly, and add complexity only when the numbers — not the architecture diagram — ask for it.`,
  },
  {
    key: "a-design-system-is-a-contract",
    author: "jonas",
    title: "A Design System Is a Contract, Not a Component Library",
    cover: img("photo-1507238691740-187a5b1d37b8"),
    tags: ["Design Systems", "Design", "Frontend"],
    daysAgo: 8,
    views: 2210,
    published: true,
    content: `The fastest way to kill a design system is to treat it as a component library. Publish a few buttons, a modal, and a color palette, then wonder why product teams keep building their own.

A component library is an inventory. A design system is an agreement about how decisions get made.

## What the contract actually says

When a team adopts a design system, they're agreeing to a few things:

- **Tokens are the vocabulary.** Color, spacing, type, radius, and motion have names, and those names mean the same thing in design tools and code.
- **Accessibility is non-negotiable.** Every interactive component handles keyboard focus, labels, and error states in the same way.
- **Changes have a migration path.** A breaking change comes with a codemod, a deprecation window, or both.
- **Product teams can still push back.** The system serves real interfaces; it isn't a museum.

If those agreements aren't explicit, teams will quietly opt out the moment the system slows them down.

## Version the decisions, not just the package

We used to ship a changelog that read like a git log: "Button: add size prop." Nobody read it. Then we started writing entries as decisions:

> **Card elevation is now two levels, not five.** Use level 1 for content on the page background and level 2 for overlays. Existing elevations 2–5 will map to level 2 until the next major release.

Support questions dropped because designers and engineers could finally see the reasoning. Six months later, that entry was the first thing quoted in a debate about a new surface color.

## Make the paved road faster than the shortcut

A design system doesn't win by mandate. It wins by being the easiest path.

For us that meant:

1. **A playground that renders real product screens,** not every prop combination.
2. **Copy-pasteable examples in the docs** that already include loading and error states.
3. **Lint rules that point to a migration,** not just an error.

When using the system takes less time than rebuilding a dropdown, adoption stops being a political conversation.

## Don't sand off the edges

The healthiest sign in our system wasn't 100% adoption. It was a team proposing a new component because their use case genuinely didn't fit.

We added a review ritual for that: the team shares three real screens, the system maintainers look for the shared pattern, and we decide together whether it belongs in the core. Sometimes the answer is "keep it local." That's a success too — it means the contract has room for context.

## Measure trust, not coverage

Coverage tells you how many screens import your package. It doesn't tell you whether people trust it. We started tracking two simpler things:

- How often a team overrides component styles with custom CSS.
- How long it takes a new engineer to ship their first UI change without asking for help.

Both went the right direction once we treated the system as a set of promises instead of a shelf of parts.

A component library asks, "What do you need?" A design system asks, "What are we agreeing to?" The second question is harder — and it's the one that lasts.`,
  },
  {
    key: "pricing-before-you-feel-ready",
    author: "priya",
    title: "Pricing Before You Feel Ready",
    cover: img("photo-1556761175-b413da4baf72"),
    tags: ["Indie Hacking", "Startups", "Pricing"],
    daysAgo: 6,
    views: 1740,
    published: true,
    content: `The hardest line of copy I've ever written was a price. Not because the number was complicated, but because charging money turns a project into a claim: I believe this is worth something to you.

For months I found reasons to delay. I needed usage analytics first. I needed a proper billing portal. I needed to be sure the product wouldn't break. All of those were real tasks, and all of them were procrastination.

## Pick a number you can say out loud

My first pricing page had three tiers and a slider. I couldn't explain it to a friend without opening a spreadsheet. That's a sign.

Now I start with one sentence: "It costs $12 a month if it saves you an hour." If I can't say the price and the reason in one breath, the packaging is too clever.

A simple ladder has been enough for most small products:

- **Free:** enough to experience the core loop, not enough to run a business on.
- **Paid:** the whole workflow for one person or a small team.
- **Team:** seats, shared billing, and the one admin control people actually ask for.

## Let the first customers teach you

Your first ten customers will not care about your pricing page. They care about whether the thing works. I offer a short founding-customer discount in exchange for a 20-minute conversation a month later.

Those conversations are where pricing gets real:

- What would make this a no-brainer at twice the price?
- What almost stopped you from paying today?
- What are you using instead, and what does that cost?

The answers are rarely about the number. They're about risk, timing, and whether the product fits an existing habit.

## Raise prices by adding a reason

Raising prices on existing customers is usually a bad trade for a tiny business. Raising them for new customers after shipping something meaningful is normal. The key is to attach the change to a visible improvement, not to a vague feeling that you left money on the table.

When I added weekly client digests, new plans moved from $9 to $15. Existing customers kept their price. Churn didn't move, and the new customers were noticeably better fits.

## The awkward parts are the product

Refunds, failed payments, and cancellations are part of the experience. I used to treat them as edge cases. Then I got a cancellation email that simply said, "It was easy to leave, I'll be back when I have more projects." That sentence was worth more than a testimonial.

Make the cancel button findable. Prorate fairly. Answer billing emails quickly. A small business earns trust in the moments a big company makes difficult.

## Start earlier than you think

If you're waiting until the product feels finished to charge, notice that the product will never feel finished. Charging is how you find out which parts of "finished" matter.

Pick a price. Write one clear sentence. Put a payment link on the page. Then let real customers shape the rest.`,
  },
  {
    key: "evaluating-llm-features-without-fooling-yourself",
    author: "theo",
    title: "Evaluating LLM Features Without Fooling Yourself",
    cover: img("photo-1519389950473-47ba0277781c"),
    tags: ["AI", "Machine Learning", "Testing"],
    daysAgo: 5,
    views: 2590,
    published: true,
    content: `Language models are exceptionally good at producing output that looks right. That makes them exceptionally good at making us fool ourselves. A demo with ten hand-picked prompts tells you almost nothing about whether a feature works.

If you're putting an LLM behind a product surface, you need an evaluation habit that's as boring as your unit tests.

## Build a small, opinionated dataset

You don't need thousands of examples to start. You need thirty that reflect reality, including the awkward ones. I collect them from three places:

1. **Real user inputs,** with permission and secrets stripped.
2. **Near misses,** where the model was almost right.
3. **Boundary cases,** like empty inputs, contradictory instructions, and hostile text.

For each example, write down what a good answer must contain, what it must never contain, and whether a human needs to review it.

## Separate the checks by kind

Different failures need different tools.

- **Hard constraints** belong in code: valid JSON, allowed enum values, required citations, no PII patterns. Check these first, deterministically.
- **Reference similarity** is useful when there's one clearly correct short answer. Embedding similarity or exact match can flag regressions cheaply.
- **Rubric grading** fits open-ended writing. A second model can score against a short rubric, but only if you spot-check its grades against humans regularly.
- **Human review** is the ground truth for tone, safety, and anything that affects money or access.

A practical pipeline runs cheap checks on every change and reserves human review for a sample plus every disagreement.

## Report rates, not anecdotes

"Evals improved" is not a result. "Grounded-answer rate rose from 78% to 86% over 60 examples, while refusal accuracy stayed flat at 92%" is.

Track the same dataset over time, and version it. If you add harder cases, add a new version instead of silently changing the old one. Otherwise next month's improvement might just be an easier test.

## Watch for the three classic traps

**Trap one: testing with the answer in the prompt.** If your examples include the expected output, you're measuring copying, not reasoning.

**Trap two: grading style instead of substance.** LLM judges love fluent, confident answers. Give your rubric explicit failure conditions and ask for evidence quotes.

**Trap three: no budget for "I don't know."** A feature that confidently hallucinates is worse than one that escalates. Make abstention a first-class, rewarded outcome.

## Ship with a seatbelt

Even a good evaluation suite won't catch everything. In production, I keep:

- A sample of raw inputs and outputs retained for a short window, with PII removed.
- A one-click way to flag a bad answer, stored with the prompt version and retrieved context.
- A kill switch that falls back to search results or a human handoff.

The goal isn't to prove the model is smart. It's to know exactly where it fails, how often, and what the product does in those moments. That's the difference between a demo and a feature people can depend on.`,
  },
];

const draft: SeedArticle = {
  key: "notes-on-incident-reviews",
  author: "maya",
  title: "Notes on Incident Reviews That People Actually Read",
  cover: "",
  tags: ["Engineering", "Leadership"],
  daysAgo: 0,
  views: 0,
  published: false,
  content: `Draft notes — still shaping the argument.

The postmortem template isn't the problem. The problem is that most reviews are written for the approval of people who weren't there.

## Things to keep

- Start with the timeline in plain language.
- Separate trigger from cause.
- Name one owner per action, with a date.

Still need: a concrete example of a review that changed a design decision.`,
};

async function main() {
  console.log("Seeding Inkwell…");

  await prisma.notification.deleteMany();
  await prisma.comment.deleteMany();
  await prisma.like.deleteMany();
  await prisma.bookmark.deleteMany();
  await prisma.postView.deleteMany();
  await prisma.follow.deleteMany();
  await prisma.session.deleteMany();
  await prisma.job.deleteMany();
  await prisma.post.deleteMany();
  await prisma.tag.deleteMany();
  await prisma.user.deleteMany();

  const passwordHash = await bcrypt.hash(DEMO_PASSWORD, 12);

  const users = {} as Record<PersonKey, { id: string; name: string; username: string }>;
  for (const person of people) {
    const user = await prisma.user.create({
      data: {
        email: person.email,
        username: person.username,
        name: person.name,
        bio: person.bio,
        passwordHash,
        createdAt: daysAgo(40, 10),
      },
      select: { id: true, name: true, username: true },
    });
    users[person.key] = user;
  }

  const allArticles = [...articles, draft];
  const posts = {} as Record<string, { id: string; title: string; slug: string; content: string }>;

  for (const article of allArticles) {
    const createdAt = daysAgo(article.daysAgo, 8);
    const post = await prisma.post.create({
      data: {
        slug: article.key,
        title: article.title,
        excerpt: article.excerpt ?? buildExcerpt(article.content),
        content: article.content,
        coverImage: article.cover || null,
        published: article.published,
        publishedAt: article.published ? daysAgo(article.daysAgo, 10) : null,
        readingTime: calculateReadingTime(article.content),
        views: article.views,
        authorId: users[article.author].id,
        createdAt,
        updatedAt: article.published ? daysAgo(article.daysAgo, 11) : daysAgo(0, 12),
        tags: {
          connectOrCreate: article.tags.map((name) => {
            const slug = slugify(name);
            return { where: { slug }, create: { name, slug } };
          }),
        },
      },
      select: { id: true, title: true, slug: true, content: true },
    });
    posts[article.key] = post;
  }

  const likePairs: Array<[string, PersonKey]> = [
    ["quiet-cost-hidden-coupling", "priya"],
    ["quiet-cost-hidden-coupling", "jonas"],
    ["quiet-cost-hidden-coupling", "theo"],
    ["quiet-cost-hidden-coupling", "amara"],
    ["designing-for-the-second-visit", "maya"],
    ["designing-for-the-second-visit", "amara"],
    ["designing-for-the-second-visit", "priya"],
    ["what-running-a-tiny-saas-taught-me-about-scope", "maya"],
    ["what-running-a-tiny-saas-taught-me-about-scope", "theo"],
    ["what-running-a-tiny-saas-taught-me-about-scope", "jonas"],
    ["rag-is-a-retrieval-problem", "maya"],
    ["rag-is-a-retrieval-problem", "priya"],
    ["rag-is-a-retrieval-problem", "jonas"],
    ["rag-is-a-retrieval-problem", "amara"],
    ["best-engineers-ask-better-questions", "maya"],
    ["best-engineers-ask-better-questions", "jonas"],
    ["best-engineers-ask-better-questions", "priya"],
    ["evaluating-llm-features-without-fooling-yourself", "maya"],
    ["evaluating-llm-features-without-fooling-yourself", "priya"],
    ["evaluating-llm-features-without-fooling-yourself", "jonas"],
    ["a-design-system-is-a-contract", "maya"],
    ["a-design-system-is-a-contract", "theo"],
    ["pricing-before-you-feel-ready", "maya"],
    ["pricing-before-you-feel-ready", "amara"],
    ["postgres-is-probably-enough", "jonas"],
    ["postgres-is-probably-enough", "priya"],
    ["postgres-is-probably-enough", "theo"],
  ];
  const likedBy = new Map<string, PersonKey[]>();
  for (const [postKey, person] of likePairs) {
    const list = likedBy.get(postKey) ?? [];
    list.push(person);
    likedBy.set(postKey, list);
  }

  for (const [postKey, likers] of likedBy) {
    await prisma.like.createMany({
      data: likers.map((person) => ({ postId: posts[postKey]!.id, userId: users[person].id })),
      skipDuplicates: true,
    });
  }

  await prisma.bookmark.createMany({
    data: [
      { postId: posts["rag-is-a-retrieval-problem"]!.id, userId: users["maya"].id },
      { postId: posts["what-running-a-tiny-saas-taught-me-about-scope"]!.id, userId: users["maya"].id },
      { postId: posts["designing-for-the-second-visit"]!.id, userId: users["theo"].id },
      { postId: posts["a-design-system-is-a-contract"]!.id, userId: users["priya"].id },
    ],
    skipDuplicates: true,
  });

  await prisma.follow.createMany({
    data: [
      { followerId: users["maya"].id, followingId: users["priya"].id },
      { followerId: users["maya"].id, followingId: users["theo"].id },
      { followerId: users["jonas"].id, followingId: users["maya"].id },
      { followerId: users["priya"].id, followingId: users["maya"].id },
      { followerId: users["priya"].id, followingId: users["theo"].id },
      { followerId: users["priya"].id, followingId: users["jonas"].id },
      { followerId: users["theo"].id, followingId: users["maya"].id },
      { followerId: users["theo"].id, followingId: users["amara"].id },
      { followerId: users["amara"].id, followingId: users["maya"].id },
      { followerId: users["amara"].id, followingId: users["priya"].id },
      { followerId: users["jonas"].id, followingId: users["amara"].id },
    ],
    skipDuplicates: true,
  });

  const comments: Array<{
    postKey: string;
    author: PersonKey;
    content: string;
    hoursAgo: number;
    replies?: Array<{ author: PersonKey; content: string; hoursAgo: number }>;
  }> = [
    {
      postKey: "quiet-cost-hidden-coupling",
      author: "theo",
      content:
        "The change-graph framing is going to stick with me. We've been debating service boundaries for weeks and this gives us a much more concrete way to talk about it.",
      hoursAgo: 30,
      replies: [
        {
          author: "maya",
          content:
            "Glad it landed. Tracing the last five product changes has been the single most useful architecture exercise I've done with a team.",
          hoursAgo: 26,
        },
      ],
    },
    {
      postKey: "quiet-cost-hidden-coupling",
      author: "amara",
      content:
        "\"The interfaces describe the call graph. They don't describe the change graph.\" I'm borrowing this for our next design review.",
      hoursAgo: 20,
    },
    {
      postKey: "rag-is-a-retrieval-problem",
      author: "maya",
      content:
        "Freezing the prompt for a week is a great constraint. We saw recall jump from 61% to 84% just by keeping headings attached to chunks.",
      hoursAgo: 15,
      replies: [
        {
          author: "theo",
          content:
            "That's a huge jump — and exactly the kind of win that gets hidden when teams only look at generation quality.",
          hoursAgo: 12,
        },
      ],
    },
    {
      postKey: "rag-is-a-retrieval-problem",
      author: "priya",
      content:
        "The permissions point deserves its own post. We almost shipped a 'helpful' cross-workspace search last quarter.",
      hoursAgo: 10,
    },
    {
      postKey: "designing-for-the-second-visit",
      author: "amara",
      content:
        "Empty states caused by returning users is such a sharp observation. Most products treat every empty screen like a first-run onboarding moment.",
      hoursAgo: 36,
    },
    {
      postKey: "what-running-a-tiny-saas-taught-me-about-scope",
      author: "jonas",
      content:
        "\"A willingness to pay is the fastest usability test\" — guilty of building three pricing calculators before asking anyone for money.",
      hoursAgo: 28,
    },
    {
      postKey: "what-running-a-tiny-saas-taught-me-about-scope",
      author: "theo",
      content:
        "The spreadsheet column about what they'd stop using at $10 more is brilliant. Stealing that.",
      hoursAgo: 22,
    },
    {
      postKey: "best-engineers-ask-better-questions",
      author: "maya",
      content:
        "I've watched this play out in design reviews. The engineer who asks what happens on retry is almost always the one who ends up owning the incident response.",
      hoursAgo: 8,
    },
    {
      postKey: "postgres-is-probably-enough",
      author: "priya",
      content:
        "My tiny SaaS runs on one Postgres instance and a single worker. It has been boring in exactly the way I hoped.",
      hoursAgo: 60,
    },
  ];

  for (const item of comments) {
    const post = posts[item.postKey]!;
    const parent = await prisma.comment.create({
      data: {
        postId: post.id,
        authorId: users[item.author].id,
        content: item.content,
        createdAt: new Date(Date.now() - item.hoursAgo * 60 * 60 * 1000),
      },
      select: { id: true },
    });
    for (const reply of item.replies ?? []) {
      await prisma.comment.create({
        data: {
          postId: post.id,
          authorId: users[reply.author].id,
          parentId: parent.id,
          content: reply.content,
          createdAt: new Date(Date.now() - reply.hoursAgo * 60 * 60 * 1000),
        },
      });
    }
  }

  console.log(`Seeded ${people.length} writers and ${allArticles.length} stories.`);
  console.log(`Demo login: maya@inkwell.dev / ${DEMO_PASSWORD}`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });

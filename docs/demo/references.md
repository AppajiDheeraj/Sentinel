# Demo video references

70 references for the Sentinel demo: 49 films from [LaunchVideo](https://www.launchvideo.com/) and 21 guides from [Edita Club](https://editaclub.com/g/). Collected 25 December 2026.

The film has no one on camera. An ElevenLabs voice narrates, and the team appears as paper cut-outs. The hard limit is 3:00.

## The direction: the same kind of trick, twice

Three of these films share a structure that fits Sentinel. Unsiloed tells a true story about an expensive typo, then replays it with the product. Traversal replays famous disasters that no longer happen. Expand fails with one prompt, then succeeds with the same one.

Our version tells the May 2026 Grok robbery as a short true-crime film. Then the same kind of trick is tried on Sentinel. The agent falls for it again, and the contract refuses.

| Time | Beat | On screen | References |
| --- | --- | --- | --- |
| 0:00 to 0:25 | **The robbery.** "This is a true story about a very expensive translation." | Macro on dots and dashes. They decode, one line is highlighted, and `~$150,000` rolls up. Labelled `Reconstruction`. | Unsiloed, Fin, Abstract, `halftone-page` |
| 0:25 to 0:38 | **The problem.** Nobody stole a key. The agent was persuaded. | Two chat bubbles on black. A second AI guards the first, and both agree. | Lightspark, Arcade |
| 0:38 to 0:48 | **The turn.** "Same kind of trick. This time, the agent has Sentinel." | Hard cut from dark to paper. First sight of the logo. | Expand, Traversal, Wispr Flow |
| 0:48 to 1:15 | **Behind the curtain.** One mandate, then three agents go shopping. | Real dashboard, with a named cursor for each agent. The price rolls from 0.84 to 0.76. | `agent-cursors`, Skydive, GigaAI |
| 1:15 to 1:45 | **The trick again.** Vendor 3 is cheapest and asks for a different wallet. Three layers check it. | Same text box as the robbery. Layers 1, 2 and 3 light in turn. | magicX, `scene-list`, Opal |
| 1:45 to 1:58 | **The refusal.** | Payment hits the wall. Two seconds of silence, then `0 USDC MOVED` alone. Cut to the real failed transaction. | Neuramill, Lightspark, Subtle Computing |
| 1:58 to 2:12 | **The approval.** The honest offer reaches the owner in Slack. | Large Slack crop, approve, receipt. | Vercel, Airtable, Chatbase |
| 2:12 to 2:32 | **The whole machine.** | Camera crosses the architecture diagram and ends at one door, `pay()`. Five checks land on five words. | CData, Edison, Skydive |
| 2:32 to 2:40 | **The team.** | Two black-and-white cut-outs, one accent colour each, names printed behind. | `paper-cutouts`, `front-page`, `cover-story` |
| 2:40 to 2:55 | **The dare.** "Try to rob it." | The same text box, empty, cursor blinking. Logo, live link, then the empty-wallet cat. | Voyage Labs, Wispr Flow |

## Rules taken from the references

1. **Story before logo.** Wispr Flow holds its logo until about 11 to 13 seconds. Ours waits until 0:38, so the robbery has to earn the wait.
2. **Change speed on purpose.** The fastest films here average 1.0 to 1.5 seconds a shot. The explaining ones run 3 to 6. Cut the robbery fast and hold the diagram.
3. **One recurring object.** magicX and Voyage Labs keep returning to one text box. Ours is the box where the attack is typed.
4. **One accent colour.** Edison uses yellow alone. Ours is Sentinel green for allowed, and red appears only on a refusal.
5. **Real screens, cropped large.** Text must read on a phone. Never show a whole dashboard at once.
6. **Words land when spoken.** Build captions and labels from the voice timestamps.
7. **Paper never freezes.** Cut-outs drift slightly while they hold.
8. **Sound marks events only.** Pop for a card, whoosh for a scene change, thud for the refusal. Mix at -14 LUFS.
9. **End on a dare.** LaunchVideo credits Wispr's offer of a Porsche to anyone who broke its product with 3.7M views. We have a live page people can attack.

We borrow structure and technique. We don't reuse footage, music, artwork or lines from these films.

## Keep it true

- The film may say "the same kind of trick". The recorded onchain refusal was a swapped-wallet attack, not Morse code. Say "the same trick" only if we run the Morse message on Rob Sentinel and record the result.
- The other accuracy rules are in the [video script](video-script.md#keep-it-true).

## LaunchVideo films

View counts are LaunchVideo's own figures.

### Whole film viewed

Frames sampled from start to finish. I counted the cuts with automatic scene detection, so they are approximate.

| # | Film | Views | Length | What it does | What we take |
| --- | --- | --- | --- | --- | --- |
| 1 | [Fin](https://www.launchvideo.com/directory/fin) | 5.3M | 85s, 64 cuts | Opens on an accusation: "The business model of banks is fraud." Found footage, engraved banknote faces, one real receipt highlighted in yellow. One headline word multiplies across the frame. | Beat 1 texture. Highlight one line of the Morse decode the way it highlights the receipt. |
| 2 | [Abstract](https://www.launchvideo.com/directory/abstract) | 5.3M | 81s, 63 cuts | A dollar figure rolls up over the founders. Archive photos fly at the camera and settle into a mosaic. A bracket measures a number. | Roll `~$150,000` in beat 1. |
| 3 | [NEURAMILL](https://www.launchvideo.com/directory/neuramill) | not listed | 65s, 67 cuts | Archive montage with black pauses between single words. Almost no product. | Full black before the contract answers. |
| 4 | [Dynamic Creatures](https://www.launchvideo.com/directory/hugo) | not listed | 56s, 38 cuts | Fast texture montage, then one character is revealed. | How the agent crew is introduced. |
| 5 | [Voyage Labs](https://www.launchvideo.com/directory/voyage-labs) | 1.8M | 77s, 50 cuts | A family story told through one text box, with polaroids and handwritten captions. Ends on the same box. | The box from the attack returns as the `/rob` box. Polaroid cards for the team. |
| 6 | [Edison Scientific](https://www.launchvideo.com/directory/edison) | not listed | 82s, 41 cuts | Black, one yellow accent, mono labels. Particles become a labelled system diagram. | One accent colour, and the build of the architecture diagram. |
| 7 | [Airtable - Hyperagent](https://www.launchvideo.com/directory/airtable-hyperagent) | 14.4M | 79s, 31 cuts | $10,000,000 on screen in the first second and again at the end. Slack cropped very large. | Repeat one number: `$150,000` at the start, `0 USDC` at the turn. Large Slack crops. |
| 8 | [Traversal AI](https://www.launchvideo.com/directory/traversal-ai-2) | not listed | 85s, 30 cuts | "If movies had Traversal." Famous disasters replay, and nothing happens because the product is there. | **Core idea.** Replay the robbery and let it fail quietly. |
| 9 | [GigaAI](https://www.launchvideo.com/directory/gigaai) | 4.5M | 86s, 27 cuts | "Your customers are already using AI agents. Those agents aren't yours." One gradient backdrop throughout. | One backdrop for every interface shot. |
| 10 | [Subquadratic](https://www.launchvideo.com/directory/subquadratic) | 13.5M | 85s, 26 cuts | A giant number behind the subject. Two versions of a system drawn side by side. | Prompt rules beside contract rules, same payment through both. |
| 11 | [Subvocal](https://www.launchvideo.com/directory/subvocal-1-3m-raise) | not listed | 77s, 23 cuts | Calmer pace, 3.2s average shot. | Pace reference for the explanation section. |
| 12 | [Wispr Flow](https://www.launchvideo.com/directory/wispr-flow-3) | 4.0M | 79s, 22 cuts | Absurd business meetings with a live interface pill floating beside the action. | A small floating status pill: `PROPOSED`, `CHECKING`, `REFUSED`. |
| 13 | [Wispr Flow](https://www.launchvideo.com/directory/wispr-flow) | not listed | 121s, 20 cuts | Children run an office. Joke first, logo at about 11 to 13s. A crayon-style drawing explains the hard part. A last gag follows the logo. | Hold the logo back, change drawing style to explain, end on a gag. |
| 14 | [CData](https://www.launchvideo.com/directory/cdata) | 1.3M | 128s, 22 cuts | One bracket shape becomes a chart frame, a gateway and columns. Many logos pass through one gate. | **Architecture beat.** One doorway shape becomes `pay()`. |
| 15 | [magicX](https://www.launchvideo.com/directory/magicx) | 4.0M | 74s, 16 cuts | One text box is the whole visual language. | Every attack in our film is typed into the same box. |
| 16 | [Arcade](https://www.launchvideo.com/directory/arcade) | 3.7M | 108s, 20 cuts | Shows the other approach failing first, told through one named person in Slack. | An AI guarding an AI fails before we show the contract. |
| 17 | [Expand](https://www.launchvideo.com/directory/expand) | not listed | 85s, 5 cuts | One prompt fails at the start. The same prompt runs again at the end and works. | **Core idea.** Same trick, run twice, different ending. |

### Opening frames and transcript

I saw only the opening, plus the full transcript.

| # | Film | Views | What it does | What we take |
| --- | --- | --- | --- | --- |
| 18 | [Unsiloed](https://www.launchvideo.com/directory/unsiloed) | 3.6M | "This is a true story about a very expensive typo." New York, 1994, one missing minus sign, shown as a macro of one character. Then: 30 years later, same person, this time with the product. | **Closest match.** "This is a true story about a very expensive translation." |
| 19 | [Lindy](https://www.launchvideo.com/directory/lindy) | not listed | "Just like a teammate" against "But unlike a teammate". A message counter climbs. | Parallel lines: you can persuade an agent, you can't persuade a contract. |
| 20 | [Xpander](https://www.launchvideo.com/directory/xpander) | 553K | Two characters on white, in the style of the old Mac and PC adverts. | Two paper agents, one attacking and one agreeing. |
| 21 | [AgentCloak](https://www.launchvideo.com/directory/agentcloak) | 2.3M | A bill climbs from $639,850 to $827,200 in a tight zoom, followed by a real chat. | Digit zoom on the amount. |
| 22 | [Sapiom](https://www.launchvideo.com/directory/sapiom) | 2.1M | "The internet never gave agents…" over a surreal garden, then a money counter. | State the gap in one sentence. |
| 23 | [Color](https://www.launchvideo.com/directory/color) | 5.1M | A quiet, late-night story with almost no pitch. | Let the first 25 seconds be story only. |
| 24 | [Dreamteam](https://www.launchvideo.com/directory/dreamteam) | 3.8M | Large money counter over problem scenes that look like real snapshots. | Snapshot texture for the robbery. |
| 25 | [Helios Intelligence](https://www.launchvideo.com/directory/helios-intelligence) | 1.9M | An old television whose screen keeps changing. | A frame for the news-style retelling. |
| 26 | [Zeromatter](https://www.launchvideo.com/directory/zeromatter) | 648K | Ink and blueprint planes with silhouettes. | Drawing style for the contract wall. |
| 27 | [Aina](https://www.launchvideo.com/directory/aina-interface) | not listed | Three black text cards carry the opening. | Title-card rhythm. |
| 28 | [Blue](https://www.launchvideo.com/directory/blue) | 9.8M | "THIS IS NOT AN IPHONE", with huge type split around one object. | `THIS IS NOT A PROMPT` split around the contract. |
| 29 | [SOTA Wives](https://www.launchvideo.com/directory/sota-wives-trailer) | 1.7M | Trailer structure, with titles set behind people. | Titles behind the team cut-outs. |
| 30 | [Subtle Computing](https://www.launchvideo.com/directory/subtle-computing) | 1.8M | "Shhh." A whisper is typed live on a phone, so proof comes first. | Show the real transaction instead of describing it. |
| 31 | [Tavus](https://www.launchvideo.com/directory/tauvus) | not listed | Late twist: the colleague was the AI. | Reveal that our agent agreed to the theft. |
| 32 | [Fish Audio](https://www.launchvideo.com/directory/fish-audio) | 13.0M | A comedian runs the demo. | A joke can carry a technical demo. |
| 33 | [Fish Audio](https://www.launchvideo.com/directory/fish-audio-6) | 10.2M | A presidential address about late gifts. | A very serious voice for a silly situation. |
| 34 | [Unify](https://www.launchvideo.com/directory/unify) | not listed | Cold-call comedy. | The seller's pressure message, read straight. |

### Transcript and one still

I did not see these moving.

| # | Film | Views | What it does | What we take |
| --- | --- | --- | --- | --- |
| 35 | [Runlayer](https://www.launchvideo.com/directory/runlayer) | 2.3M | "For years, I was the one who said no." Delivered as a rousing speech. | Give the contract a voice whose only word is no. |
| 36 | [Altitude](https://www.launchvideo.com/directory/altitude) | 550K | "Banking is necessary, but banks are not." | One line built on a contrast. |
| 37 | [Chatbase](https://www.launchvideo.com/directory/chatbase-5) | 21K | A person approves a refund from Slack. | The approval step. |
| 38 | [Rain](https://www.launchvideo.com/directory/rain) | 98K | Agent vaults with limits on how much, when and where. | Show the mandate as five short limits. |
| 39 | [Opal Security](https://www.launchvideo.com/directory/opal-security) | 142K | Allow, block or steer an agent. | Plain verbs on the Guardian stage. |
| 40 | [Nasiko](https://www.launchvideo.com/directory/nasiko) | 1.8M | "Which agent did that? Whose is it? What did it cost? No one can say." | Question list that the receipts answer. |
| 41 | [Wispr Flow](https://www.launchvideo.com/directory/wispr-flow-4) | 4.8M | Office cutaways, then a last gag: "Mark, the launch is done." | End gag after the logo. |

### One still only

Useful for composition only.

| # | Film | Views | What it does | What we take |
| --- | --- | --- | --- | --- |
| 42 | [Link](https://www.launchvideo.com/directory/link) | 3.5M | Stripe's wallet for agents. A plain green pill logo. | Calm treatment of money. |
| 43 | [Agentcard](https://www.launchvideo.com/directory/agentcard) | 64K | "If you are building" in serif over a glowing horizon. | Quiet title card. |
| 44 | [Lightspark](https://www.launchvideo.com/directory/lightspark-2) | 29K | Chat bubbles on black: "Can you pay our company's bills?" "Sure, I can pay those for you." | **Problem beat.** An agent agreeing too easily. |
| 45 | [Lightspark](https://www.launchvideo.com/directory/lightspark) | 324K | "$0.00" alone on grey. | **Climax frame.** `0 USDC MOVED`, nothing else. |
| 46 | [Notion](https://www.launchvideo.com/directory/notion) | 1.7M | "One shared brain for every agent." | Short claim, large type. |
| 47 | [Anthropic](https://www.launchvideo.com/directory/anthropic-22) | 16.9M | Frame split between two macro textures with serif type. | Split paper (agents) against brick (contract). |
| 48 | [Skydive](https://www.launchvideo.com/directory/skydive) | 2.4M | 3D isometric office with agents at work. | **Behind the curtain.** Our isometric architecture art as a place. |
| 49 | [Vercel](https://www.launchvideo.com/directory/vercel) | 546K | Slack window on black with the mono caption "a request comes in from slack". | Slack staging and caption style. |

### LaunchVideo articles read

- [What we learned making launch videos](https://www.launchvideo.com/blog/we-made-a-lot-of-launch-videos-here-s-what-we-learned)
- [The science behind every viral launch video on X](https://www.launchvideo.com/blog/the-science-behind-every-viral-launch-video-on-x)
- [Tech launch video formats that work](https://www.launchvideo.com/blog/the-tech-launch-video-formats-that-actually-work)
- [Best SaaS launch videos of 2026](https://www.launchvideo.com/blog/best-saas-product-launch-videos-of-2026-with-actionable-tips-real-examples)
- [Anatomy of the Airtable Hyperagent film](https://www.launchvideo.com/blog/airtable-hyperagent-14m-views-anatomy)
- [The 2026 launch video index](https://www.launchvideo.com/blog/the-launch-video-index-2026)

They agree on a hook in the first 3 to 5 seconds and one job per film. Most recommend 60 to 90 seconds. We run longer because judges need the working demo and the architecture.

## Edita Club guides

Edita opens three free guides a day, and all three were used on 25 December. Read `front-page`, `scene-list` and `halftone-page` next.

### Full guide read



| # | Guide | What it does | What we take |
| --- | --- | --- | --- |
| 50 | [paper-cutouts](https://editaclub.com/g/paper-cutouts/) | Cut-out people with soft contact shadows on near-white paper. Serif italic lead-in with a bold sans key word. Pops scale 0 to 1.08 to 1.0, cards stagger by about 80ms, and paper always drifts. | **Team introduction** and all paper motion. |
| 51 | [3d-explainer](https://editaclub.com/g/3d-explainer/) | Two colours and one accent. An object breaks out of its card, with a callout line to a label. Background swaps once per idea, and words land on their timestamps. Mix at -14 LUFS. | Contract and Guardian explanation. |
| 52 | [agent-cursors](https://editaclub.com/g/agent-cursors/) | Named, coloured cursors work inside a live app. Every action writes a log line, and checklist rows light on the spoken word. | **Planner, Scout, Negotiator** working at once. |

### Cover viewed, guide not read

The notes describe the cover image, not the guide.

| # | Guide | What it does | What we take |
| --- | --- | --- | --- |
| 53 | [front-page](https://editaclub.com/g/front-page/) | Black-and-white portrait with one item left in colour. Serif lead-in, and the key word sits in selection handles. | Main reference for the two team photos. |
| 54 | [cover-story](https://editaclub.com/g/cover-story/) | Same layout with only the red scarf kept in colour. | Give each team member one accent colour. |
| 55 | [halftone-page](https://editaclub.com/g/halftone-page/) | Halftone portrait, telephone prop, one word on a gold block. | Robbery newspaper page. |
| 56 | [retro-tv](https://editaclub.com/g/retro-tv/) | Old television with the key word on its screen. | "This May" news opening. |
| 57 | [3d-type](https://editaclub.com/g/3d-type/) | Objects on coloured blocks above heavy type. | Vendor cards. |
| 58 | [cutout-grid](https://editaclub.com/g/cutout-grid/) | Four paper layouts in one grid. | Vendor comparison. |
| 59 | [paper-motion](https://editaclub.com/g/paper-motion/) | Many cut-outs gather above one word. | All the agents gather above `propose`. |
| 60 | [cobalt-posters](https://editaclub.com/g/cobalt-posters/) | Grey poster with one bright circle behind the figure. | Attack title card. |
| 61 | [poster-reel](https://editaclub.com/g/poster-reel/) | Poster layouts with a title crossing the figure. | Chapter cards. |
| 62 | [cobalt-collage](https://editaclub.com/g/cobalt-collage/) | Profile statue, paper texture, one green word. | The word `CONTROL`. |
| 63 | [ivory-page](https://editaclub.com/g/ivory-page/) | One huge word behind a seated person. | Depth: type behind the cut-out. |
| 64 | [statue-story](https://editaclub.com/g/statue-story/) | Stone bust with small caption type. | The contract as something that doesn't react. |
| 65 | [legend-intro](https://editaclub.com/g/legend-intro/) | Glossy phone surrounded by question-mark tiles. | The offers before they are checked. |
| 66 | [wall-words](https://editaclub.com/g/wall-words/) | Large name printed on the wall behind the person. | Team names printed into the scene. |
| 67 | [screen-to-wall](https://editaclub.com/g/screen-to-wall/) | An on-screen chat box grows to fill the room. | Move from the attack box into the machine. |
| 68 | [scene-list](https://editaclub.com/g/scene-list/) | Numbered list beside a framed clip. | Layers 1, 2 and 3 with the active one lit. |
| 69 | [chat-showreel](https://editaclub.com/g/chat-showreel/) | Work appears inside a chat thread. | Purchase progress in Slack. |
| 70 | [photo-pops](https://editaclub.com/g/photo-pops/) | Photo cards appear in the person's hand. | Evidence cards. |

[中文](README.md) | [English](README_EN.md)

# Reed · 芦苇

> “Man is but a reed, the most feeble thing in nature; but he is a thinking reed.”
> — Blaise Pascal, [Pensées, §347](https://www.gutenberg.org/files/18269/18269-h/18269-h.htm#SECTION_VI)

**Turn one draft into a WeChat article, Xiaohongshu cards and a long image.**

Reed is a free, open-source publishing tool that runs in your browser. Paste text, import Word or write Markdown. Try any of the <!-- gen:theme-count -->227 themes<!-- /gen:theme-count --> on your article, then copy the formatted result into the WeChat Official Accounts editor. No installation or account required.

For a book club recap, you might keep the full story on WeChat, feature three reading spots on Xiaohongshu and lead with the group photo in a long image. **Edit each version separately. Untouched paragraphs still follow the shared draft.** You can also connect your own AI to edit the text or build a WeChat story with taps and swipes on a separate canvas.

**[Open Reed](https://wechat.yoru-and-akari.dev)** · [Browse themes](https://wechat.yoru-and-akari.dev/themes) · [Try Motion](https://wechat.yoru-and-akari.dev/motion/) · [Full feature list](docs/features_EN.md)

https://github.com/user-attachments/assets/b62198c9-acfc-4364-8dc0-5d027a9a897e

![The same book club recap as Markdown, a WeChat article, Xiaohongshu cards and a long image](docs/images/reed-one-source-three-outputs.png)

<details>
<summary><strong>Try the book club example in English</strong></summary>

```markdown
# Reading into spring

An April book swap by the lake

## Afternoon | Trade a book

We spread a blanket by the lake on Saturday and laid out more than thirty books. Before anyone picked one, we made a pact.

> Tell the next reader about the first time you read the book.

One reader brought a novel she was halfway through. On the bookmark she had written an invitation to finish it together.

## Walk | A one-page reading map

We followed the boardwalk north, stopping to read a few pages wherever we liked. When we got back, we each marked a spot on the map.

- The bench under the willow is just right for poetry.
- From the end of the pier you can see the mountains across the lake.
- The window seat in the old bookshop catches the sun at three.

## Letters | A note for the next reader

Before we left, we each slipped a favorite line into a book. Next month we’ll start by reading those notes aloud.

**Next time**  Bring a collection of short stories on the third Sunday in May.

---

Lakeside Book Club · April notes
```

1. Paste the example into a new article in [Reed](https://wechat.yoru-and-akari.dev). Switch between the first three modes to see how the same `##` heading looks in each layout.
2. In **Xiaohongshu cards**, click **Pick a block** above the preview, then click **A one-page reading map**. Replace the line with `## Three places to read by the lake`. Check **Start a new card here** and click **Apply**.
3. Return to WeChat. The original heading is still there. To try the card design in the screenshot, choose **Aurora** under **Templates** in the cards view.

</details>

[Four modes](#four-modes) · [From draft to publication](#from-draft-to-publication) · [Articles and backups](#articles-and-backups) · [Create with AI](#create-with-ai) · [Self-hosting](#self-hosting) · [License](#license-and-sources)

**⭐ If Reed saves you time, please star the repository so more creators can find it.**

## Four modes

Reed has English and Chinese interfaces. The screenshots show the Chinese interface. Most technical guides are in Chinese.

| [WeChat article](docs/rendering.md) | [Xiaohongshu cards](docs/xhs-cards.md) |
|:--:|:--:|
| ![Write Markdown, preview a WeChat article and browse themes side by side](docs/images/reed-wechat-editor.png) | ![Automatic card pagination and the Aurora template](docs/images/reed-xiaohongshu-cards.png) |
| Preview at 375 or 677 pixels wide. Copy the whole article into WeChat or select a passage in the preview to copy it with formatting. | The first H1 becomes the cover. Reed paginates the rest. The default template supports 3:4, 1:1 and 9:16. Nine more public templates are included. Export a 1080px-wide PNG or the full set as a ZIP. |
| **[Long image](docs/long-image.md)** | **[Motion](docs/motion.md)** |
| ![The long image preview with the header, sections and export settings](docs/images/reed-long-image.png) | ![The motion canvas, elements and sequence of interactions](docs/images/reed-motion-composer.png) |
| The first H1 and photo form the header by default. H2s start sections. Consecutive photos line up in equal-height rows. Export a 1080 or 1440px-wide JPG or PNG. Reed splits images that exceed the browser’s height limit. | Arrange text, icons and illustrations on a separate canvas. Choose from five interactions, including scrolling and swiping sideways, and set the order in which elements appear. Copy the finished story into WeChat. |

To design a card or long image template, start with the [public card examples](card-templates/public/) and follow the [`.reedcard` format guide](docs/card-template-format.md). Motion stores its drafts separately. Use the composer’s **稿子 → 存成文件** menu to save a draft as JSON before switching devices.

## From draft to publication

### Bring in your text and photos

Your first article is blank. The sample preview stays out of your draft. Select **Open sample** to explore the syntax, or start with your own material.

- **Write or import.** Open a `.docx` or `.md` file, or paste plain text. If Reed interprets line breaks as paragraphs, you can restore the original text with one click. Use the toolbar to set headings, insert tables or copy formatting between blocks.
- **Add photos.** Drop images into the editor or type `![Book club photo]()` to leave a placeholder. Under **Images**, fill gaps, crop photos and choose compression or original quality. Arrange multiple images in a carousel with a shared aspect ratio or a grid with two to four columns.
- **Plan the title and credits.** The first heading or line gives the draft its name until you rename it. Keep alternate titles, author information and cover ideas in **Article info**.

<details>
<summary>Markdown reference, including carousels, grids, equations and Mermaid diagrams</summary>

Standard headings, lists, inline formatting, fenced code blocks and GFM tables work alongside these extensions.

| Syntax | Result |
|---|---|
| `==highlight==` | Highlighted words |
| `## KICKER \| Heading` | Automatically numbered section with an optional label |
| `> A memorable line` | Pull-quote card |
| `:::quote` / `:::center` … `:::` | Quotation box / centered emphasis |
| `![Caption](src)` | Image with an automatic figure number. An empty URL creates an upload placeholder |
| `![Caption](img:key)` | Existing hosted image reference. Public HTTPS image URLs also work |
| `:::carousel 4:3 Title` … `:::` | Same-ratio carousel, default `4:3` |
| `:::gallery 3 1:1 Title` … `:::` | Image grid, default two square columns |
| A standalone `$$ … $$` block | Equation rendered as SVG. Inline equations are not supported |
| A fence with language `mermaid` and an optional caption | Diagram rendered to PNG and uploaded |
| `@signature` | Article credits block |
| `<!-- Note -->` | Source-only editorial note. Code fences preserve it literally |
| Front matter `titles` / `cover` | Title candidates / cover suggestion, shown only in the side panel |

Use the [sample article](src/lib/sample.ts) and [Skill](skills/wechat-typesetter/SKILL.md) as examples. Cropping, equations and WeChat HTML constraints are documented in [Rendering and images](docs/rendering.md).

</details>

### Reuse your layout in the next issue

| Compare themes on your own article | Adjust typography and save a footer |
|:--:|:--:|
| ![Three themes side by side on the same book club recap](docs/images/reed-theme-comparison.png) | ![Body text size, a recurring invitation and a past issue](docs/images/reed-custom-layout.png) |

Filter the [theme library](https://wechat.yoru-and-akari.dev/themes) by style, complexity, color or source and star your favorites. Click **Compare** on up to three themes, then **Try current article**. Only **Apply this theme** saves a choice.

- **Save a recurring design in My brands.** Under **Custom typography**, adjust any of 23 settings, including font size, line spacing, heading numbers and captions. Add credits, a QR code and past issues to the **WeChat footer**. A brand also remembers your card and long image settings. Applying it preserves the new article’s text.
- **Keep occasional text in Snippets.** Save registration details or directions once and insert them at the cursor when you need them.

### Edit each version and check the result

| Give a section its own card and title | Catch a missing group photo before copying |
|:--:|:--:|
| ![Renaming the reading map and starting a new card in the Xiaohongshu version](docs/images/reed-platform-edition.png) | ![The publish check flags a missing image on line 11 and explains how WeChat links are handled](docs/images/reed-publish-check.png) |

Switch to the target platform and choose **Customize** to set a title, cover or ending. After the first change, the button reads **Edit version**. Use **Pick a block** in the preview to hide or rewrite a passage. **Start a new card here** affects just the cards. A standalone `---` in the source also starts a new card, adds a divider in WeChat and, at its last occurrence, marks the closing section of the long image.

If the source changes and Reed can no longer match an edit to its paragraph, it keeps the edit for review. You can attach it to another paragraph, append it to the ending or resume following the source. [How brands and editions work](docs/documents.md#品牌和平台版本)

Before copying a full article or exporting, Reed checks images, links, credits and layout. Click **Find it** to jump to a missing photo. External links become numbered references at the end of the WeChat article. For cards and long images you can choose **Show URLs**.

Click **Copy to WeChat**, paste into the WeChat editor, set the cover there and preview before publishing. If clipboard access is restricted, go to **More** and export **Preview page HTML** with its own copy button. Choose **Clean article HTML** for the formatted body alone.

## Articles and backups

Reed saves drafts automatically in the current browser. Open **My articles** with the arrow beside the title. Search titles and locally loaded text, star or duplicate an article, or recover it from the recycle bin. Before a major edit, click the clock to save a named version. Restoring a version creates a new draft and leaves the current one intact. [Local version history](docs/history.md)

**Before switching devices or clearing site data, make a backup under More.**

| What you want to do | Which file to use |
|---|---|
| Continue on another computer or hand off to an editor | Choose **Package this article · .reed** or **Back up all articles · .reed**. The package includes the source, platform edits, layouts and available local images. **Open a .reed file** creates a new copy of each article. |
| Write in another editor | Download the `.md` file with **Markdown source**. For a text backup of all articles, choose JSON. Images still depend on their original URLs. |
| Deliver the finished work | Export HTML for WeChat, PNG or ZIP for cards, and JPG or PNG for a long image. |
| Share your own card or long image design | Send the `.reedcard` template so others can apply it to their own writing. |

**Review the source and original photos before sharing a `.reed` file.** The package is unencrypted. It may include paragraphs hidden from an edition, uncropped photos and their metadata. Custom templates are included only if you confirm you have permission and choose to include them. External images remain URLs. Reed flags missing local files. Version history, favorites, saved brands and snippets stay in the original browser.

After import, cards and long images can use the packaged photos locally. Before copying to WeChat or exporting HTML, confirm the uploads under **Images** so WeChat can load them. [Portable packages](docs/portable.md)

## Create with AI

Reed supplies prompts, a writing Skill and an optional connection to your own AI client. You choose the model.

- **Draft an article.** Open **Write with AI**. Give your prompt or the [writing Skill](https://wechat.yoru-and-akari.dev/skill.md) to ChatGPT, Claude, Codex or another tool, then paste the Markdown back into Reed.
- **Make a diagram.** Open **Diagram with AI**, give the prompt and [diagram-design-zh](https://github.com/patrick-xin/diagram-design-zh) to your AI and insert the resulting PNG. The Chinese adaptation by patrick-xin is MIT-licensed and based on [Cathryn Lavery’s original](https://github.com/cathrynlavery/diagram-design).
- **Rewrite one version.** Under **Xiaohongshu cards → Customize → Adapt with AI**, try “Write one paragraph for each reading spot. End by asking which one the reader would visit first.” The copied prompt includes the shared draft. Review it before sharing. Paste the rewrite into the dialog and apply it to the cards alone.
- **Connect an AI editor.** Choose **Connect my AI to this version** to use a Remote MCP client such as Claude Code or OpenCode. The client can read this version’s name and text, including passages that still follow the shared draft. Once the AI writes back, the version becomes independent. To edit the shared draft, use **Settings → Advanced → Let AI edit this article**.

Each article can have one connection at a time. Revoke it before changing access. If both sides edit the same text, Reed pauses sync so you can keep either version or both. [Remote MCP setup](docs/remote-mcp.md) · [Skill in this repository](skills/wechat-typesetter/SKILL.md) · [HTML fallback](https://wechat.yoru-and-akari.dev/skill) · [AI index](https://wechat.yoru-and-akari.dev/llms.txt)

## Data and publishing boundaries

- **Drafts stay in your browser by default.** Remote MCP uploads a temporary copy of the selected source or platform text. A client with the token can read and write that copy. Access lasts 24 hours by default. Revocation deletes the copy immediately. Expiry blocks access immediately and scheduled cleanup removes the copy. Your local draft remains.
- **Uploaded images are public.** Reed saves uploads in the site’s object storage. Importing a Word document also attempts to upload its embedded images. Anyone with an `/api/img/…` URL can view the file. Anonymous uploads have quotas. By default, images uploaded anonymously are eligible for removal after seven days if no cloud draft references them. A local reference alone won’t keep them online. Once WeChat has copied an image, the published article uses WeChat’s stored version.
- **Authors and publishers are responsible for content.** The service checks file types, formats and quotas, and does not review article or image content. Illegal content, sexual content involving minors, infringing or privacy-violating content, malware, scams and bulk file-storage abuse are prohibited. Files can be deleted and further uploads refused.

Read the [Terms of use](https://wechat.yoru-and-akari.dev/terms). Submit rights complaints through the [feedback form](https://wechat.yoru-and-akari.dev/feedback) or **Settings → Feedback** with the exact URL, evidence of your rights or authorization, and contact details. The server forwards the message and keeps the receiving address private. The hosted service may change, be limited or go offline. The software is provided without warranty. Self-hosters manage their own storage, domains and terms.

## Why I built Reed

My job involves typesetting WeChat articles, and the same piece often has to become Xiaohongshu cards and an event recap image as well. The tools I used either wanted a login and a paid membership for the good templates, or did not support Markdown. One article meant redoing the layout in several tools, and pasting into the WeChat editor still broke the formatting, which I then fixed by hand.

Once AI started drafting for me, this felt even more awkward: the draft took seconds, and the typesetting was still manual work.

So I built Reed: write the draft once, get all three outputs, and let AI take part directly. I use it every day, and it keeps improving through real publishing work.

— Yoru

## Self-hosting

On the public site you can write, format, upload images and export without signing in. **The site owner** can sign in to sync [articles](docs/documents.md), [motion drafts](docs/motion.md) and custom templates across devices. The [Agent REST API](docs/agent-api.md) and its Python client can send a draft to the owner’s cloud library, let a human edit it and read back the result. Writes check the version first. Self-host Reed to run your own private owner workspace.

For local development, use **Node.js 24**. From a fresh clone, install dependencies and copy the example configuration.

```bash
npm ci
cp .env.example .env
```

In PowerShell, use `Copy-Item .env.example .env` for the copy step. **Delete the `NODE_ENV` line from `.env` before running `npm run dev`.** Open [http://localhost:3000](http://localhost:3000).

- To enable image uploads, configure the [image worker](mopai-worker/). See [Configuration](docs/configuration.md) for secrets, storage and production deployment.
- Use `npm run build` for a regular build. The motion composer is built outside this repository. Without those files, the editor shows a placeholder. The release command `npm run build:release` requires the [built motion site](docs/motion.md). Set `REED_MOTION_SITE` to specify its directory.
- For development conventions and checks, see [AGENTS.md](AGENTS.md) and the [verification guide](docs/verification.md).

## How it's built

WeChat preview, copy and export share a rendering pipeline from Markdown through a semantic AST and a theme to fully inline HTML. Reed uses a single root `<section>`, inlines the styles, turns equations into SVG and renders diagrams as images.

One particularly elusive bug made the text narrower as you scrolled down. The WeChat editor duplicated and merged outer `<section>` elements, and each extra layer cost 20px of width. Folding the horizontal padding into `max-width` fixed it. Today `npm run verify:themes` renders every theme and checks it against WeChat’s rules. There are also 100+ test files and 60+ real-browser acceptance scripts. [Rendering and images](docs/rendering.md)

I handle product decisions, interface design and real-device testing. I write most of the code with AI coding tools such as Claude Code and Codex.

## License and sources

Reed is licensed under **AGPL-3.0-or-later**. See [LICENSE](LICENSE).

<!-- BEGIN GENERATED: readme-theme-sources — npm run sync:docs -->
The library contains **227 themes**: 3 originals and 224 adapted from 9 upstream projects. Authors, licenses and provenance are recorded in shared metadata.

See [THEME-SOURCES](THEME-SOURCES.md) for the audit. Project acknowledgements and adaptation notes come from [credits.ts](src/lib/credits.ts) and appear in [References](https://wechat.yoru-and-akari.dev/references) and [LICENSES/NOTICE](LICENSES/NOTICE.md).
<!-- END GENERATED: readme-theme-sources -->

Promo video music: *House Vibez* by Lily J (Mixkit Stock Music Free License). Sound effects include Freesound CC-BY assets: [*Whoosh Simpler*](https://freesound.org/people/original_sound/sounds/364660/) by original_sound (CC-BY-3.0), [*Deal.ogg*](https://freesound.org/people/egomassive/sounds/536784/) (original recording by F4ngy, CC-BY-3.0), and [*Bright Synth Ping*](https://freesound.org/people/subquire/sounds/833599/) by subquire (CC-BY-4.0); remaining SFX are CC0.

[Feature list](docs/features_EN.md) · [Documents and editor](docs/documents.md) · [Xiaohongshu cards](docs/xhs-cards.md) · [Template file format](docs/card-template-format.md) · [Long images](docs/long-image.md) · [Interactive stories](docs/motion.md) · [Brand and compatibility](docs/branding.md)

Reed’s Chinese name is **芦苇**. The repository name `wechat-md-studio` and existing domains stay unchanged.

**⭐ If you like Reed, a star helps.**
